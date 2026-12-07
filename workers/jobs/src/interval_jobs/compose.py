"""Composition root (ADR-0012): the only place that builds adapters.

Every process (the CLI and the queue consumer) gets its ports from here, so
swapping a service means changing this file and one adapter.
"""

import base64
import json
import os
import sys
from collections.abc import Generator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import cast
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import boto3  # pyright: ignore[reportMissingTypeStubs]
import httpx
import psycopg
from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from psycopg.conninfo import conninfo_to_dict

from interval_jobs import log
from interval_jobs.adapters.bullmq_queue import BullmqConsumer, BullmqQueue
from interval_jobs.adapters.file_sink import FileEventSink
from interval_jobs.adapters.firehose_sink import FirehoseClient, FirehoseEventSink
from interval_jobs.adapters.http_fetcher import HttpxFetcher
from interval_jobs.adapters.http_github_app import HttpGitHubApp
from interval_jobs.adapters.http_native_push import (
    ApnsConfig,
    FcmConfig,
    HttpNativePush,
)
from interval_jobs.adapters.http_ocr import HttpOcr
from interval_jobs.adapters.http_webpush import HttpWebPush
from interval_jobs.adapters.openai_compatible import (
    GOOGLE,
    GROQ,
    OpenAiCompatibleClient,
    Provider,
    azure,
)
from interval_jobs.adapters.openrouter import ListedOutputPrices, OpenRouterClient
from interval_jobs.adapters.openrouter_batches import OpenRouterBatches
from interval_jobs.adapters.openrouter_decisions import (
    CheapestListed,
    OpenRouterDecisions,
)
from interval_jobs.adapters.polite_fetcher import PoliteFetcher
from interval_jobs.adapters.postgres import PostgresAi, PostgresStore, unit_of_work
from interval_jobs.adapters.s3_files import S3Client, S3Files
from interval_jobs.adapters.sqs_queue import SqsClient, SqsConsumer, SqsQueue
from interval_jobs.adapters.trafilatura_extractor import TrafilaturaExtractor
from interval_jobs.adapters.tts import (
    DeepgramTts,
    ElevenLabsTts,
    InworldTts,
    PollyClient,
    PollyTts,
)
from interval_jobs.adapters.voyage import VoyageClient
from interval_jobs.ai.gateway import AiGateway
from interval_jobs.events.emitter import Emitter
from interval_jobs.github.app_token import AppKeyError, load_private_key
from interval_jobs.pipeline import ModelJob, StageServices, UnitOfWork
from interval_jobs.ports import (
    AiLedger,
    EventSink,
    Files,
    GitHubApp,
    JobQueue,
    NativePush,
    Ocr,
    QueueConsumer,
    TtsProvider,
    WebPush,
)
from interval_jobs.tagging import DECISIONS_PREFIX
from interval_jobs.webpush import private_key

LOCAL_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})
USER_AGENT = "Interval/0.0 (personal learning platform; feed reader)"


def database_url() -> str:
    url = os.environ.get("DATABASE_URL")
    if not url:
        sys.exit("DATABASE_URL is not set; copy .env.example to .env")
    # CLAUDE.md: never touch a non-local database. Parse as libpq does, so `?host=` or
    # `?hostaddr=` in the query cannot override the host in the URL. On the VM the
    # database is the compose service `postgres`; write-env.sh lists it explicitly. Only
    # compose-style service names count: entries with a dot or colon (a domain or an IP
    # address) are ignored, so the allowlist can never open a remote host.
    entries = (e.strip() for e in os.environ.get("ALLOWED_DB_HOSTS", "").split(","))
    allowed = LOCAL_HOSTS | {e for e in entries if e and "." not in e and ":" not in e}
    params = conninfo_to_dict(url)
    hosts = {
        str(params.get("host") or "localhost"),
        str(params.get("hostaddr") or "127.0.0.1"),
    }
    # The guard protects developer machines. Deployed tasks set INTERVAL_RUNTIME=aws
    # (infra/src/aws-stack.ts), where the database is RDS by design.
    deployed = os.environ.get("INTERVAL_RUNTIME") == "aws"
    if not hosts <= allowed and os.environ.get("CI") != "true" and not deployed:
        sys.exit(
            f"Refusing to touch database host {sorted(hosts)}: "
            "only localhost (or ALLOWED_DB_HOSTS) outside CI."
        )
    return url


def _required(name: str) -> str:
    value = os.environ.get(name)
    if not value:
        sys.exit(f"{name} is not set; see .env.example")
    return value


def league_time_zone() -> ZoneInfo:
    """ADR-0045: weekly leagues run Monday to Sunday in the battle windows' zone
    (BATTLE_WINDOW_TIME_ZONE, the web app's too), UTC when it's empty (Q-P5-12)."""
    name = os.environ.get("BATTLE_WINDOW_TIME_ZONE") or "UTC"
    try:
        return ZoneInfo(name)
    except (ValueError, ZoneInfoNotFoundError):
        sys.exit(f"Invalid BATTLE_WINDOW_TIME_ZONE: {name}")


def event_sink() -> EventSink:
    """DB-5: Firehose when deployed (both modes), a JSON-lines file in development."""
    transport = os.environ.get("EVENTS_TRANSPORT")
    if transport == "file":
        return FileEventSink(Path(_required("EVENTS_DIR")))
    if transport == "firehose":
        stream = _required("EVENTS_STREAM")
        # boto3 is untyped; the adapter's protocol names the one call it makes.
        client = cast(
            FirehoseClient,
            boto3.client(  # pyright: ignore[reportUnknownMemberType]
                "firehose", region_name=_required("AWS_REGION")
            ),
        )
        return FirehoseEventSink(client, stream)
    sys.exit("EVENTS_TRANSPORT must be file or firehose; see .env.example")


def files() -> Files | None:
    """DB-6, ADR-0011: the private content bucket, S3 or SeaweedFS (S3_ENDPOINT); None
    without PRIVATE_CONTENT_BUCKET, so a worker without it still runs the rest."""
    bucket = os.environ.get("PRIVATE_CONTENT_BUCKET")
    if not bucket:
        return None
    endpoint = os.environ.get("S3_ENDPOINT") or None
    # boto3 is untyped; the adapter's protocol names the calls it makes.
    client = cast(
        S3Client,
        boto3.client(  # pyright: ignore[reportUnknownMemberType]
            "s3", region_name=_required("AWS_REGION"), endpoint_url=endpoint
        ),
    )
    return S3Files(client, bucket)


def ocr() -> Ocr | None:
    """ADR-0022: the Tesseract service; None without OCR_URL (scanned pages wait)."""
    url = os.environ.get("OCR_URL")
    return HttpOcr(url) if url else None


def web_push() -> WebPush | None:
    """P3-W17-S05b (Q-P3-18): the agent hook's web push; None without the VAPID
    private key and subject (nudges are then skipped, logged), or with a key that
    can't be used."""
    raw = os.environ.get("VAPID_PRIVATE_KEY", "").strip()
    subject = os.environ.get("VAPID_SUBJECT", "").strip()
    # A deployment's generated placeholder (48 characters) until the owner runs
    # `pnpm push:keys`; a real key is 43.
    if len(raw) != 43:
        log.info("agent: push off", reason="no VAPID private key (or a placeholder)")
        return None
    if not subject.startswith(("mailto:", "https:")):
        log.info("agent: push off", reason="VAPID_SUBJECT isn't mailto: or https:")
        return None
    try:
        key = private_key(raw)
    except ValueError as error:
        log.error("agent: the VAPID private key can't be used", error=str(error))
        return None
    return HttpWebPush(httpx.Client(), key, subject)


def native_push() -> NativePush | None:
    """P4-W19-S04b (Q-P4-03): APNs and FCM, each on only when its secrets parse. A
    deployment's generated placeholders (until the owner adds the real keys) are off,
    logged; None when neither platform is on."""
    apns: ApnsConfig | None = None
    fcm: FcmConfig | None = None
    try:
        key = serialization.load_pem_private_key(
            base64.b64decode(os.environ.get("APNS_KEY", ""), validate=True), None
        )
        team, key_id = (
            os.environ.get("APNS_TEAM_ID", ""),
            os.environ.get("APNS_KEY_ID", ""),
        )
        if isinstance(key, ec.EllipticCurvePrivateKey) and team and key_id:
            apns = ApnsConfig(team, key_id, key, os.environ.get("APNS_SANDBOX") == "1")
    except (ValueError, UnsupportedAlgorithm):
        pass
    if apns is None:
        log.info(
            "push: APNs off", reason="no usable APNS_KEY / APNS_TEAM_ID / APNS_KEY_ID"
        )
    try:
        account = json.loads(
            base64.b64decode(os.environ.get("FCM_SERVICE_ACCOUNT", ""), validate=True)
        )
        key = serialization.load_pem_private_key(account["private_key"].encode(), None)
        if isinstance(key, rsa.RSAPrivateKey):
            fcm = FcmConfig(
                str(account["project_id"]), str(account["client_email"]), key
            )
    except (ValueError, KeyError, TypeError, AttributeError, UnsupportedAlgorithm):
        pass
    if fcm is None:
        log.info("push: FCM off", reason="no usable FCM_SERVICE_ACCOUNT")
    if apns is None and fcm is None:
        return None
    return HttpNativePush(
        httpx.Client(http2=True), apns, fcm, clock=lambda: datetime.now(UTC)
    )


def github_app() -> GitHubApp | None:
    """ADR-0024, P2-W12-S02: Interval's GitHub App; None without its id and key, or with
    a key that can't be used (a deployment's placeholder): reads are then skipped."""
    app_id = os.environ.get("GITHUB_APP_ID", "").strip()
    key = os.environ.get("GITHUB_APP_PRIVATE_KEY", "").strip()
    if not app_id or not key:
        log.info("github: off (GITHUB_APP_ID / GITHUB_APP_PRIVATE_KEY not set)")
        return None
    try:
        return HttpGitHubApp(app_id, load_private_key(key))
    except AppKeyError as error:
        log.error("github: the App's private key can't be used", error=str(error))
        return None


def _sqs_client() -> SqsClient:
    # boto3 is untyped; the adapter's protocol names the calls it makes.
    return cast(
        SqsClient,
        boto3.client(  # pyright: ignore[reportUnknownMemberType]
            "sqs", region_name=_required("AWS_REGION")
        ),
    )


def _queue_transport() -> str:
    transport = os.environ.get("QUEUE_TRANSPORT")
    if transport not in ("bullmq", "sqs"):
        sys.exit("QUEUE_TRANSPORT must be bullmq or sqs; see .env.example")
    return transport


def queue_for_enqueue() -> JobQueue:
    """ADR-0014: BullMQ on Valkey (local, VM) or SQS (full AWS)."""
    if _queue_transport() == "bullmq":
        return BullmqQueue(_required("VALKEY_URL"))
    prefix = _required("SQS_QUEUE_URL_PREFIX")
    return SqsQueue(_sqs_client(), prefix)


def queue_consumer() -> QueueConsumer:
    if _queue_transport() == "bullmq":
        return BullmqConsumer(_required("VALKEY_URL"))
    prefix = _required("SQS_QUEUE_URL_PREFIX")
    return SqsConsumer(_sqs_client(), prefix)


@dataclass(frozen=True)
class Services:
    store: PostgresStore
    fetcher: PoliteFetcher
    extractor: TrafilaturaExtractor
    events: Emitter
    ai: PostgresAi


@contextmanager
def services() -> Generator[Services]:
    """One unit of work plus the web and parsing adapters; commits on success.

    Events are flushed when the unit of work ends, whether or not it succeeded. The AI
    ledger has its own autocommit connection: a model call is paid for when it returns,
    so its usage row must outlive a job that fails afterwards (OPS-4).
    """
    url = database_url()
    events = Emitter(event_sink())
    try:
        with (
            unit_of_work(url) as store,
            psycopg.connect(url, autocommit=True) as ledger,
            httpx.Client(headers={"user-agent": USER_AGENT}) as http,
        ):
            yield Services(
                store,
                PoliteFetcher(HttpxFetcher(http)),
                TrafilaturaExtractor(),
                events,
                PostgresAi(ledger),
            )
    finally:
        events.flush()


@contextmanager
def stage_units() -> Generator[UnitOfWork]:
    """Units of work for the pipeline's stages, sharing one web client and extractor.

    A stage's unit is only its database transaction: no event sink, AI ledger or web
    client per delivery.
    """
    url = database_url()
    with httpx.Client(headers={"user-agent": USER_AGENT}) as http:
        # One polite fetcher per process: robots.txt and per-domain spacing are shared
        # by every stage thread (ING-1).
        fetcher = PoliteFetcher(HttpxFetcher(http))
        extractor = TrafilaturaExtractor()

        @contextmanager
        def unit() -> Generator[StageServices]:
            with unit_of_work(url) as store:
                yield StageServices(store, fetcher, extractor)

        yield unit


def _azure() -> tuple[Provider, ...]:
    """Azure AI Foundry when its endpoint and deployment are set (ADR-0062)."""
    base = os.environ.get("AZURE_AI_BASE_URL", "").strip()
    deployment = os.environ.get("AZURE_AI_DEPLOYMENT", "").strip()
    return (azure(base, deployment),) if base and deployment else ()


def ai_gateway(ledger: AiLedger, http: httpx.Client) -> AiGateway:
    """The one way to a model (ADR-0008): OpenRouter and Voyage AI (ADR-0007), and Groq,
    Google or Azure AI Foundry for a "groq:", "google:" or "azure:" model (ADR-0020,
    ADR-0021, ADR-0062)."""
    key = _required("OPENROUTER_API_KEY")
    prices = ListedOutputPrices(http)  # one price list for every OpenRouter client
    return AiGateway(
        ledger,
        OpenRouterClient(http, key, output_price=prices),
        VoyageClient(http, os.environ.get("VOYAGE_API_KEY") or None),
        decisions=OpenRouterDecisions(http, key, output_price=prices),
        batches=OpenRouterBatches(http, key, output_price=prices),
        others={
            spec.provider: OpenAiCompatibleClient(
                spec, http, os.environ.get(spec.key_name) or None
            )
            for spec in (GROQ, GOOGLE, *_azure())
        },
    )


@contextmanager
def model_job(variable: str) -> Generator[ModelJob | None]:
    """A model-backed stage with the model its eval picked (ADR-0010): TAGGING_MODEL
    (P1-W3-S02), EMBEDDING_MODEL (P1-W3-S04) or NOTES_MODEL (P2-W12-S05), off until
    set. Each call gets a short
    autocommit ledger connection: a paid call is recorded even if its stage then
    fails (OPS-4)."""
    model = os.environ.get(variable, "").strip()
    if not model:
        log.info(f"{variable}: off (not set)")
        yield None
        return
    url = database_url()
    with httpx.Client() as http:

        @contextmanager
        def gateway() -> Generator[AiGateway]:
            with psycopg.connect(url, autocommit=True) as ledger:
                yield ai_gateway(PostgresAi(ledger), http)

        listed = model.removeprefix(DECISIONS_PREFIX)
        if not model.startswith(DECISIONS_PREFIX) or "," not in listed:
            yield ModelJob(model, gateway)
            return
        try:
            cheapest = CheapestListed(http, [m.strip() for m in listed.split(",")])
        except ValueError as error:
            raise SystemExit(f"{variable}: {error}") from error
        yield ModelJob(model, gateway, lambda: DECISIONS_PREFIX + cheapest())


def tts_providers(client: httpx.Client) -> list[TtsProvider]:
    """TTS-1, Q-P4-07 (P4-W22-S03): each provider on only when its key (and voice)
    exists; none until the owner adds them, so nothing is generated before."""
    providers: list[TtsProvider] = []
    key, voice = (
        os.environ.get("ELEVENLABS_API_KEY"),
        os.environ.get("ELEVENLABS_VOICE"),
    )
    if key and voice:
        providers.append(ElevenLabsTts(client, key, voice))
    key, voice = os.environ.get("INWORLD_API_KEY"), os.environ.get("INWORLD_VOICE")
    if key and voice:
        providers.append(InworldTts(client, key, voice))
    # ADR-0062: the same key and voice model the explainer videos use.
    key, voice = (
        os.environ.get("DEEPGRAM_API_KEY"),
        os.environ.get("DEEPGRAM_VOICE_MODEL"),
    )
    if key and voice:
        providers.append(DeepgramTts(client, key, DeepgramTts.model_id(voice)))
    # Polly signs with the worker's own AWS credentials (as S3); its voice turns it on.
    voice = os.environ.get("POLLY_VOICE")
    if voice:
        polly = cast(
            PollyClient,
            boto3.client(  # pyright: ignore[reportUnknownMemberType]
                "polly", region_name=_required("AWS_REGION")
            ),
        )
        providers.append(PollyTts(polly, voice))
    return providers


def tts_provider(client: httpx.Client) -> TtsProvider | None:
    """The provider the blind test chose (TTS_PROVIDER), for voicing (P4-W22-S04); None
    when it isn't set or its key isn't there."""
    chosen = os.environ.get("TTS_PROVIDER")
    return next((p for p in tts_providers(client) if p.provider == chosen), None)


def media_files() -> Files | None:
    """The public media bucket (CACHE-4, P4-W22-S04): CloudFront's /media/* in AWS; a
    VM's own SeaweedFS (MEDIA_S3_ENDPOINT) even when its private files are in S3 (owner,
    2026-11-10). None without MEDIA_BUCKET."""
    bucket = os.environ.get("MEDIA_BUCKET")
    if not bucket:
        return None
    client = cast(
        S3Client,
        boto3.client(  # pyright: ignore[reportUnknownMemberType]
            "s3",
            region_name=_required("AWS_REGION"),
            endpoint_url=os.environ.get("MEDIA_S3_ENDPOINT") or None,
        ),
    )
    return S3Files(client, bucket)
