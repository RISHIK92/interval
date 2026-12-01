// ADR-0064: syncs the Reels catalogue from the public media bucket, where `./worker
// publish` puts each ready video (video/docs/publishing.md). Same env as the web:
// DATABASE_URL and the media bucket's (MEDIA_BUCKET, MEDIA_S3_ENDPOINT locally).
import { S3Client } from "@aws-sdk/client-s3";
import { mediaEnv } from "../src/env";
import { createDb } from "../src/server/adapters/kysely";
import { kyselyReels } from "../src/server/adapters/kysely-reels";
import { s3Files } from "../src/server/adapters/s3-files";
import { syncCatalogue } from "../src/server/reel-catalogue";

const url = process.env["DATABASE_URL"];
if (url === undefined) {
  console.error("DATABASE_URL is not set; copy .env.example to .env");
  process.exit(1);
}
const config = mediaEnv();
const media = s3Files(
  new S3Client({
    region: config.AWS_REGION,
    ...(config.MEDIA_S3_ENDPOINT === undefined
      ? {}
      : { endpoint: config.MEDIA_S3_ENDPOINT, forcePathStyle: true }),
  }),
  config.MEDIA_BUCKET,
);
// The owner runs this against the real database at release: name the target first.
console.log(
  `syncing reels into ${new URL(url).host} from bucket ${config.MEDIA_BUCKET}`,
);
const db = createDb(url);
try {
  const report = await syncCatalogue({ media, reels: kyselyReels(db) });
  console.log(JSON.stringify(report));
  if (report.failed.length > 0) process.exitCode = 1;
} finally {
  await db.destroy();
}
