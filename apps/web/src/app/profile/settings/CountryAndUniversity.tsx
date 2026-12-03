import { countriesByName, countryName } from "../../../server/countries";
import type { University } from "../../../server/ports";
import { Button } from "../../ui/Button";
import { FIELD_OUTLINED } from "../../ui/field";
import {
  chooseUniversityAction,
  removeCountryAction,
  removeUniversityAction,
  setCountryAction,
  typeUniversityAction,
} from "../actions";

// P3-W14-S02 (§6.7, Q-P3-08; owner, 2026-11-02): optional, for country boards; set or
// changed once a month, removed at any time.
export function CountrySection({
  country,
  changeableFrom,
  refused,
}: {
  country: string | null;
  changeableFrom: Date | null;
  refused: boolean;
}) {
  const locked = changeableFrom !== null;
  return (
    <section
      id="country"
      aria-label="Country"
      className="flex scroll-mt-6 flex-col gap-2"
    >
      {refused ? (
        <p role="alert" className="text-wrong">
          A country can be changed once a month.
        </p>
      ) : null}
      <form action={setCountryAction} className="flex flex-col gap-2">
        <label htmlFor="country" className="text-sm font-semibold">
          Country <span className="font-normal text-ink-muted">· optional</span>
        </label>
        <div className="flex flex-wrap gap-2.5">
          <select
            id="country"
            name="country"
            defaultValue={country ?? ""}
            disabled={locked}
            required
            aria-describedby={locked ? "country-opens" : "country-what"}
            className={`${FIELD_OUTLINED} max-w-[360px] flex-[1_1_220px]`}
          >
            <option value="" disabled>
              Not set
            </option>
            {countriesByName().map(({ code, name }) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
          {locked ? null : (
            <Button
              type="submit"
              variant="secondary"
              className="h-12 px-5 text-[15px]"
            >
              Save country
            </Button>
          )}
        </div>
        <p id="country-what" className="text-[13px] text-ink-muted">
          Puts you on your country&apos;s boards on Play.
        </p>
        {locked ? <Opens id="country-opens" from={changeableFrom} /> : null}
      </form>
      {country === null ? null : (
        <form action={removeCountryAction}>
          <button
            type="submit"
            className="cursor-pointer text-sm font-semibold text-select"
          >
            Remove country
          </button>
        </form>
      )}
    </section>
  );
}

function Opens({ id, from }: { id?: string; from: Date }) {
  return (
    <p id={id} className="text-sm text-ink-muted">
      You can change it again from{" "}
      {/* The first whole (UTC) day it's open: it opens at the hour it last changed. */}
      {new Date(from.getTime() + 86_400_000).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })}
      .
    </p>
  );
}

const UNIVERSITY_PROBLEMS: Record<string, string> = {
  soon: "A university can be changed once a month.",
  name: "A university's name is 2 to 120 letters, without hidden characters.",
};

function UniversityName({ university }: { university: University }) {
  return (
    <>
      <span className="font-semibold">{university.name}</span>
      <span className="block text-sm text-ink-muted">
        {university.country === null
          ? "Added by players"
          : countryName(university.country)}
      </span>
    </>
  );
}

// P3-W14-S03 (§6.7, ADR-0032; owner, 2026-11-02): optional, for university boards;
// picked from the list or typed, unverified; changed once a month, removed any time.
export function UniversitySection({
  university,
  changeableFrom,
  problem,
  query,
  matches,
}: {
  university: University | null;
  changeableFrom: Date | null;
  problem: string | undefined;
  query: string;
  matches: University[] | null;
}) {
  return (
    <section
      id="university"
      aria-label="University"
      className="flex scroll-mt-6 flex-col gap-2"
    >
      <h3 className="text-sm font-semibold">
        University{" "}
        <span className="font-normal text-ink-muted">· optional</span>
      </h3>
      <p className="text-[13px] text-ink-muted">
        Puts you on your university&apos;s board on Play.
      </p>
      {problem !== undefined && Object.hasOwn(UNIVERSITY_PROBLEMS, problem) ? (
        <p role="alert" className="text-wrong">
          {UNIVERSITY_PROBLEMS[problem]}
        </p>
      ) : null}
      {university === null ? null : (
        <div className="rounded-2xl bg-well px-4 py-3">
          <UniversityName university={university} />
        </div>
      )}
      {changeableFrom !== null ? (
        <Opens from={changeableFrom} />
      ) : (
        <>
          <form
            action="/profile/settings#university"
            method="get"
            role="search"
            className="flex flex-wrap gap-2.5"
          >
            <label className="sr-only" htmlFor="uq">
              Find your university
            </label>
            <input
              id="uq"
              name="uq"
              type="search"
              defaultValue={query}
              placeholder="Find your university"
              minLength={2}
              className={`${FIELD_OUTLINED} flex-[1_1_220px]`}
            />
            <Button
              type="submit"
              variant="secondary"
              className="h-12 px-5 text-[15px]"
            >
              Search
            </Button>
          </form>
          {matches === null ? null : matches.length === 0 ? (
            <p className="text-ink-muted">
              No university matches. You can type its name below.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {matches.map((match) => (
                <li
                  key={match.id}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-well px-4 py-3"
                >
                  <div>
                    <UniversityName university={match} />
                  </div>
                  <form action={chooseUniversityAction}>
                    <input type="hidden" name="universityId" value={match.id} />
                    <Button
                      type="submit"
                      variant="secondary"
                      aria-label={`Choose ${match.name}`}
                    >
                      Choose
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
          )}
          <form action={typeUniversityAction} className="flex flex-col gap-2">
            <label htmlFor="university-name" className="text-sm text-ink-muted">
              Not listed? Type its name
            </label>
            <div className="flex flex-wrap gap-2.5">
              <input
                id="university-name"
                name="name"
                required
                minLength={2}
                maxLength={120}
                className={`${FIELD_OUTLINED} flex-[1_1_220px]`}
              />
              <Button
                type="submit"
                variant="secondary"
                className="h-12 px-5 text-[15px]"
              >
                Use this name
              </Button>
            </div>
          </form>
        </>
      )}
      {university === null ? null : (
        <form action={removeUniversityAction}>
          <button
            type="submit"
            className="cursor-pointer text-sm font-semibold text-select"
          >
            Remove university
          </button>
        </form>
      )}
    </section>
  );
}
