import { countriesByName, countryName } from "../../../server/countries";
import type { University } from "../../../server/ports";
import { Button } from "../../ui/Button";
import { FIELD } from "../../ui/field";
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
    <section aria-label="Country">
      <h3 className="text-section">Country</h3>
      <p className="mt-1 text-ink-muted">
        Optional. It puts you on your country&apos;s boards on Play.
      </p>
      {refused ? (
        <p role="alert" className="mt-2 text-wrong">
          A country can be changed once a month.
        </p>
      ) : null}
      <form action={setCountryAction} className="mt-3 flex flex-col gap-3">
        <label className="sr-only" htmlFor="country">
          Country
        </label>
        <select
          id="country"
          name="country"
          defaultValue={country ?? ""}
          disabled={locked}
          required
          aria-describedby={locked ? "country-opens" : undefined}
          className={FIELD}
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
        {locked ? (
          <Opens id="country-opens" from={changeableFrom} />
        ) : (
          <Button type="submit">Save country</Button>
        )}
      </form>
      {country === null ? null : (
        <form action={removeCountryAction} className="mt-3">
          <Button type="submit" variant="secondary">
            Remove country
          </Button>
        </form>
      )}
    </section>
  );
}

function Opens({ id, from }: { id?: string; from: Date }) {
  return (
    <p id={id} className="text-ink-muted">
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
    <section id="university" aria-label="University" className="scroll-mt-6">
      <h3 className="text-section">University</h3>
      <p className="mt-1 text-ink-muted">
        Optional. It puts you on your university&apos;s board on Play.
      </p>
      {problem !== undefined && Object.hasOwn(UNIVERSITY_PROBLEMS, problem) ? (
        <p role="alert" className="mt-2 text-wrong">
          {UNIVERSITY_PROBLEMS[problem]}
        </p>
      ) : null}
      {university === null ? null : (
        <div className="mt-3 rounded-2xl bg-well px-4 py-3">
          <UniversityName university={university} />
        </div>
      )}
      {changeableFrom !== null ? (
        <div className="mt-3">
          <Opens from={changeableFrom} />
        </div>
      ) : (
        <>
          <form
            action="/profile/settings#university"
            method="get"
            role="search"
            className="mt-3 flex gap-2"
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
              className={FIELD}
            />
            <Button type="submit" variant="secondary">
              Search
            </Button>
          </form>
          {matches === null ? null : matches.length === 0 ? (
            <p className="mt-3 text-ink-muted">
              No university matches. You can type its name below.
            </p>
          ) : (
            <ul className="mt-3 flex flex-col gap-2">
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
          <form
            action={typeUniversityAction}
            className="mt-3 flex flex-col gap-3"
          >
            <label htmlFor="university-name" className="text-ink-muted">
              Not listed? Type its name
            </label>
            <input
              id="university-name"
              name="name"
              required
              minLength={2}
              maxLength={120}
              className={FIELD}
            />
            <Button type="submit">Use this name</Button>
          </form>
        </>
      )}
      {university === null ? null : (
        <form action={removeUniversityAction} className="mt-3">
          <Button type="submit" variant="secondary">
            Remove university
          </Button>
        </form>
      )}
    </section>
  );
}
