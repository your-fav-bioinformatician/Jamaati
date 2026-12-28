// Majors search: POST /majors/search (api/search.py) with whichever filters
// are set (combined with AND). Every filter lives in the URL
// (?q, hs, gpa, mbti, tags, jobs, private, lat, lon), so a reload or the
// back button from a department restores the same search.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { postMajorFilters, searchMajors } from '../api/client';
import { useFetch } from '../api/useFetch';
import { fill } from '../i18n';
import { useLang } from '../i18n/LangProvider';
import { MBTI_TYPES, TRACKS, isOption } from '../i18n/options';
import { useToast } from '../theme/Toast';
import { AppText } from '../theme/text';
import { hp, wp } from '../theme/responsive';
import { AppCard, FieldInput, FieldLabel, FieldSelect, GhostButton, Icon, SecondaryButton, ToggleSwitch } from '../theme/widgets';
import { EmptyState, Fetched, PageHeader } from '../shared/Status';
import { MajorCard } from '../shared/MajorCard';
import { MultiSelect } from '../shared/MultiSelect';
import { useSyncedParam } from '../shared/useSyncedParam';
import { parseGpa } from '../quiz/intake';
import '../shared/page.css';
import './search.css';

const PAGE_SIZE = 20;

export default function SearchScreen() {
  const { s, lang } = useLang();
  const t = s.search;
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [text, setText, query] = useSyncedParam('q');
  const [gpaText, setGpaText, gpaParam] = useSyncedParam('gpa', 500);
  const [locating, setLocating] = useState(false);

  const hs = isOption(TRACKS, params.get('hs')) ? params.get('hs') : null;
  const mbti = isOption(MBTI_TYPES, params.get('mbti')) ? params.get('mbti') : null;
  const selectedTags = useMemo(() => [...new Set(params.getAll('tags').filter(Boolean))], [params]);
  const selectedJobs = useMemo(
    () => [...new Set(params.getAll('jobs').filter((v) => /^\d+$/.test(v)).map(Number))],
    [params],
  );
  const privateOnly = params.get('private') === '1';
  const lat = Number.parseFloat(params.get('lat'));
  const lon = Number.parseFloat(params.get('lon'));
  const near = Number.isFinite(lat) && Number.isFinite(lon);
  const gpa = parseGpa(gpaParam);

  const filters = {
    ...(query.trim() && { query: query.trim() }),
    ...(hs && { hs }),
    ...(mbti && { mbti }),
    ...(gpa !== null && { gpa }),
    ...(selectedTags.length && { tags: selectedTags }),
    ...(selectedJobs.length && { jobs: selectedJobs }),
    ...(privateOnly && { is_private: true }),
    ...(near && { lat, lon }),
  };
  const active = Object.keys(filters).length > 0;
  const key = `${JSON.stringify(filters)}|${lang}`;
  const filtersResult = useFetch((signal) => postMajorFilters(filters, lang, signal), `major-filters:${key}`);
  const result = useFetch((signal) => searchMajors(filters, lang, signal), key, active);

  const facetData = filtersResult.data;
  const trackOptions = useMemo(() => {
    if (!facetData?.hs) return TRACKS;
    const allowed = new Set(facetData.hs);
    return TRACKS.filter((o) => allowed.has(o.value) || o.value === hs);
  }, [facetData, hs]);
  const mbtiOptions = useMemo(() => {
    if (!facetData?.mbti_types) return MBTI_TYPES;
    const allowed = new Set(facetData.mbti_types);
    return MBTI_TYPES.filter((o) => allowed.has(o.value) || o.value === mbti);
  }, [facetData, mbti]);
  const tagOptions = useMemo(() => facetData?.tags ?? [], [facetData]);
  const jobOptions = useMemo(
    () => (facetData?.jobs ?? []).map((job) => ({ value: job.id, label: job.name })),
    [facetData],
  );

  const setParam = (name, value) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value === null || value === undefined || value === '') next.delete(name);
        else next.set(name, value);
        return next;
      },
      { replace: true },
    );

  const setListParam = (name, values) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete(name);
        for (const v of values) next.append(name, String(v));
        return next;
      },
      { replace: true },
    );

  const toggleNear = () => {
    if (near) {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('lat');
          next.delete('lon');
          return next;
        },
        { replace: true },
      );
      return;
    }
    if (!navigator.geolocation) return toast(t.locationUnavailable);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.set('lat', pos.coords.latitude.toFixed(4));
            next.set('lon', pos.coords.longitude.toFixed(4));
            return next;
          },
          { replace: true },
        );
      },
      () => {
        setLocating(false);
        toast(t.locationUnavailable);
      },
      { timeout: 15_000 },
    );
  };

  const clearAll = () => setParams({}, { replace: true });

  const emptyFor = (opts) =>
    filtersResult.status === 'loading' && !opts.length
      ? s.common.loading
      : filtersResult.status === 'error'
        ? s.common.error
        : t.noOptions;
  const tagsEmpty = emptyFor(tagOptions);
  const jobsEmpty = emptyFor(jobOptions);

  return (
    <div className="page">
      <div className="page__inner">
        <PageHeader title={t.title} subtitle={t.subtitle} />

        <AppCard padding={`${hp(2.6)} ${wp(2.6)}`} className="search__filters">
          <div className="search__query">
            <label className="visually-hidden" htmlFor="search-query">
              {t.query}
            </label>
            <FieldInput id="search-query" type="search" placeholder={t.queryPlaceholder} value={text} onChange={setText} suffix={<Icon name="search" size="20px" />} />
          </div>

          <div className="search__grid">
            <div>
              <FieldLabel htmlFor="search-hs">{t.track}</FieldLabel>
              <FieldSelect id="search-hs" options={trackOptions} placeholder={t.anyTrack} clearable value={hs} onChange={(v) => setParam('hs', v)} />
            </div>
            <div>
              <FieldLabel htmlFor="search-gpa">{t.gpa}</FieldLabel>
              <FieldInput id="search-gpa" inputMode="numeric" placeholder={s.intake.step2.gpaPlaceholder} value={gpaText} onChange={setGpaText} />
              <p style={{ ...AppText.body({ percent: 1.4, color: gpaText.trim() && gpa === null ? 'var(--color-accent)' : 'var(--color-primary)' }), marginTop: hp(0.6) }}>
                {gpaText.trim() && parseGpa(gpaText) === null ? s.intake.messages.gpaInvalid : t.gpaHelper}
              </p>
            </div>
            <div>
              <FieldLabel htmlFor="search-mbti">{t.mbti}</FieldLabel>
              <FieldSelect id="search-mbti" options={mbtiOptions} placeholder={t.anyMbti} clearable value={mbti} onChange={(v) => setParam('mbti', v)} />
            </div>
          </div>

          <div className="search__row">
            <div>
              <FieldLabel htmlFor="search-tags">{t.tags}</FieldLabel>
              <MultiSelect
                id="search-tags"
                options={tagOptions}
                selected={selectedTags}
                onChange={(v) => setListParam('tags', v)}
                placeholder={t.tagsPlaceholder}
                emptyText={tagsEmpty}
                removeLabel={t.removeOption}
              />
            </div>
            <div>
              <FieldLabel htmlFor="search-jobs">{t.jobs}</FieldLabel>
              <MultiSelect
                id="search-jobs"
                options={jobOptions}
                selected={selectedJobs}
                onChange={(v) => setListParam('jobs', v)}
                placeholder={t.jobsPlaceholder}
                emptyText={jobsEmpty}
                removeLabel={t.removeOption}
              />
            </div>
          </div>

          <div className="search__footer">
            <div className="search__toggles">
              <button type="button" role="switch" aria-checked={near} className="search__near" onClick={toggleNear} disabled={locating}>
                <ToggleSwitch on={near} />
                <span style={AppText.body({ percent: 1.7 })}>{locating ? t.locating : t.nearMe}</span>
              </button>
              <button type="button" role="switch" aria-checked={privateOnly} className="search__near" onClick={() => setParam('private', privateOnly ? null : '1')}>
                <ToggleSwitch on={privateOnly} />
                <span style={AppText.body({ percent: 1.7 })}>{t.privateOnly}</span>
              </button>
            </div>
            {active && <GhostButton label={t.clear} onClick={clearAll} />}
          </div>
        </AppCard>

        <div style={{ marginTop: hp(3) }}>
          {active ? (
            <Fetched result={result}>{(majors) => <Results key={key} majors={majors} />}</Fetched>
          ) : (
            <EmptyState icon="travel_explore" title={t.prompt} />
          )}
        </div>
      </div>
    </div>
  );
}

function Results({ majors }) {
  const { s, num } = useLang();
  // Remounted (keyed by the search) for every new search, so paging restarts.
  const [shown, setShown] = useState(PAGE_SIZE);

  if (!majors.length) return <EmptyState title={s.search.empty} />;

  return (
    <>
      <p className="count-line" style={AppText.body({ percent: 1.6, color: 'var(--color-primary)' })} aria-live="polite">
        {fill(s.search.count, { n: num(majors.length) })}
      </p>
      <ul className="card-grid">
        {majors.slice(0, shown).map((m) => (
          <li key={m.id}>
            <MajorCard major={m} />
          </li>
        ))}
      </ul>
      {shown < majors.length && (
        <div className="more-row">
          <SecondaryButton label={s.common.showMore} onClick={() => setShown((n) => n + PAGE_SIZE)} />
        </div>
      )}
    </>
  );
}
