-- migrate:up
-- ADR-0062 (accepted 2026-11-30): Deepgram behind the TTS port and in the blind test; the
-- owner voices Listen with it (2026-12-02). Its calls count against the shared budget as
-- the other providers' do.
alter type ai_provider add value if not exists 'deepgram';

-- A fourth voice in the blind test (TTS-1): label D.
alter table tts_sample drop constraint tts_sample_provider_check,
  add constraint tts_sample_provider_check
    check (provider in ('elevenlabs', 'inworld', 'polly', 'deepgram')),
  drop constraint tts_sample_voice_label_check,
  add constraint tts_sample_voice_label_check
    check (voice_label in ('A', 'B', 'C', 'D'));

-- migrate:down
-- Only with no Deepgram or D sample stored. Postgres can't drop an enum value:
-- 'deepgram' stays (as earlier ones).
alter table tts_sample drop constraint tts_sample_voice_label_check,
  add constraint tts_sample_voice_label_check
    check (voice_label in ('A', 'B', 'C')),
  drop constraint tts_sample_provider_check,
  add constraint tts_sample_provider_check
    check (provider in ('elevenlabs', 'inworld', 'polly'));
