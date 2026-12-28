// Careers catalog list (api/catalog.py). Every filter lives in the URL
// (?q, branches, stability, income, mbti, skills, workplaces, interests),
// so reloading or navigating back from a career restores the same list.
//   no filters  → GET  /catalog/titles
//   any filter  → POST /catalog/search (all active filters combined with AND)
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getCatalogTitles, postCatalogFilters, searchCatalog } from '../api/client';
import { useFetch } from '../api/useFetch';
import { fill } from '../i18n';
import { useLang } from '../i18n/LangProvider';
import { MBTI_TYPES, isOption } from '../i18n/options';
import { AppText } from '../theme/text';
import { hp, wp } from '../theme/responsive';
import { AppCard, AppChip, FieldInput, FieldLabel, FieldSelect, GhostButton, Icon } from '../theme/widgets';
import { MultiSelect } from '../shared/MultiSelect';
import { EmptyState, Fetched, PageHeader } from '../shared/Status';
import { useSyncedParam } from '../shared/useSyncedParam';
import { ROUTES } from '../paths';
import '../shared/page.css';
import './catalog.css';

const INCOME_VALUES = new Set(['low', 'medium', 'high']);

const formatStabilityLabel = (label, lang) =>
  lang === 'en' && label ? label[0].toUpperCase() + label.slice(1) : label;

export default function CatalogScreen() {
  const { s, lang, num } = useLang();
  const c = s.catalog;
  const [params, setParams] = useSearchParams();
  const [text, setText, query] = useSyncedParam('q');

  const trimmed = query.trim();
  const selectedBranches = useMemo(() => {
    const vals = [...params.getAll('branches'), ...params.getAll('branch')].filter(Boolean);
    return [...new Set(vals)];
  }, [params]);
  const stability = params.get('stability') || null;
  const rawIncome = params.get('income');
  const income = INCOME_VALUES.has(rawIncome) ? rawIncome : null;
  const mbti = isOption(MBTI_TYPES, params.get('mbti')) ? params.get('mbti') : null;
  const selectedSkills = useMemo(() => [...new Set(params.getAll('skills').filter(Boolean))], [params]);
  const selectedWorkplaces = useMemo(() => [...new Set(params.getAll('workplaces').filter(Boolean))], [params]);
  const selectedInterests = useMemo(() => [...new Set(params.getAll('interests').filter(Boolean))], [params]);

  const filters = {
    ...(trimmed && { query: trimmed }),
    ...(selectedBranches.length && { branches: selectedBranches }),
    ...(stability && { stability }),
    ...(income && { income }),
    ...(mbti && { mbti }),
    ...(selectedSkills.length && { skills: selectedSkills }),
    ...(selectedWorkplaces.length && { workplaces: selectedWorkplaces }),
    ...(selectedInterests.length && { interests: selectedInterests }),
  };
  const active = Object.keys(filters).length > 0;
  const key = `${JSON.stringify(filters)}|${lang}`;

  const filterData = useFetch((signal) => postCatalogFilters(filters, lang, signal), `catalog-filters:${key}`);

  const branchOptions = useMemo(
    () => filterData.data?.branches ?? [],
    [filterData.data?.branches],
  );
  const stabilityOptions = useMemo(
    () =>
      (filterData.data?.stabilities ?? []).map((o) => {
        const label = formatStabilityLabel(o.label, lang);
        return { value: o.value, en: label, ar: label };
      }),
    [filterData.data?.stabilities, lang],
  );
  const incomeOptions = useMemo(() => {
    const all = [
      { value: 'low', en: c.incomeLow, ar: c.incomeLow },
      { value: 'medium', en: c.incomeMedium, ar: c.incomeMedium },
      { value: 'high', en: c.incomeHigh, ar: c.incomeHigh },
    ];
    if (!filterData.data?.incomes) return all;
    const allowed = new Set(filterData.data.incomes);
    return all.filter((o) => allowed.has(o.value) || o.value === income);
  }, [filterData.data?.incomes, c.incomeLow, c.incomeMedium, c.incomeHigh, income]);
  const mbtiOptions = useMemo(() => {
    if (!filterData.data?.mbti_types) return MBTI_TYPES;
    const allowed = new Set(filterData.data.mbti_types);
    return MBTI_TYPES.filter((o) => allowed.has(o.value) || o.value === mbti);
  }, [filterData.data?.mbti_types, mbti]);
  const skillOptions = useMemo(
    () => filterData.data?.skills ?? [],
    [filterData.data?.skills],
  );
  const workplaceOptions = useMemo(
    () => filterData.data?.workplaces ?? [],
    [filterData.data?.workplaces],
  );
  const interestOptions = useMemo(
    () => filterData.data?.interests ?? [],
    [filterData.data?.interests],
  );

  const result = useFetch(
    (signal) => (active ? searchCatalog(filters, lang, signal) : getCatalogTitles(lang)),
    key,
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
        if (name === 'branches') next.delete('branch');
        for (const v of values) next.append(name, String(v));
        return next;
      },
      { replace: true },
    );

  const clearAll = () => setParams({}, { replace: true });

  const optionsEmpty =
    filterData.status === 'loading' && !filterData.data
      ? s.common.loading
      : filterData.status === 'error'
        ? s.common.error
        : c.noOptions;

  return (
    <div className="page">
      <div className="page__inner">
        <PageHeader title={c.title} subtitle={c.subtitle} />

        <AppCard padding={`${hp(2.6)} ${wp(2.6)}`} className="catalog__filters">
          <div className="catalog__search">
            <label className="visually-hidden" htmlFor="catalog-search">
              {c.search}
            </label>
            <FieldInput
              id="catalog-search"
              type="search"
              placeholder={c.searchPlaceholder}
              value={text}
              onChange={setText}
              suffix={<Icon name="search" size="20px" />}
            />
          </div>

          <div className="catalog__grid">
            <div>
              <FieldLabel htmlFor="catalog-stability">{c.stability}</FieldLabel>
              <FieldSelect
                id="catalog-stability"
                options={stabilityOptions}
                placeholder={c.anyStability}
                clearable
                value={stability}
                onChange={(v) => setParam('stability', v)}
              />
            </div>
            <div>
              <FieldLabel htmlFor="catalog-income">{c.income}</FieldLabel>
              <FieldSelect
                id="catalog-income"
                options={incomeOptions}
                placeholder={c.anyIncome}
                clearable
                value={income}
                onChange={(v) => setParam('income', v)}
              />
            </div>
            <div>
              <FieldLabel htmlFor="catalog-mbti">{c.mbtiFilter}</FieldLabel>
              <FieldSelect
                id="catalog-mbti"
                options={mbtiOptions}
                placeholder={c.anyMbti}
                clearable
                value={mbti}
                onChange={(v) => setParam('mbti', v)}
              />
            </div>
          </div>

          <div className="catalog__multi">
            <div>
              <FieldLabel htmlFor="catalog-branches">{c.branches}</FieldLabel>
              <MultiSelect
                id="catalog-branches"
                options={branchOptions}
                selected={selectedBranches}
                onChange={(v) => setListParam('branches', v)}
                placeholder={c.branchesPlaceholder}
                emptyText={optionsEmpty}
                removeLabel={c.removeOption}
              />
            </div>
            <div>
              <FieldLabel htmlFor="catalog-skills">{c.skills}</FieldLabel>
              <MultiSelect
                id="catalog-skills"
                options={skillOptions}
                selected={selectedSkills}
                onChange={(v) => setListParam('skills', v)}
                placeholder={c.skillsPlaceholder}
                emptyText={optionsEmpty}
                removeLabel={c.removeOption}
              />
            </div>
            <div>
              <FieldLabel htmlFor="catalog-workplaces">{c.workplaces}</FieldLabel>
              <MultiSelect
                id="catalog-workplaces"
                options={workplaceOptions}
                selected={selectedWorkplaces}
                onChange={(v) => setListParam('workplaces', v)}
                placeholder={c.workplacesPlaceholder}
                emptyText={optionsEmpty}
                removeLabel={c.removeOption}
              />
            </div>
            <div>
              <FieldLabel htmlFor="catalog-interests">{c.interests}</FieldLabel>
              <MultiSelect
                id="catalog-interests"
                options={interestOptions}
                selected={selectedInterests}
                onChange={(v) => setListParam('interests', v)}
                placeholder={c.interestsPlaceholder}
                emptyText={optionsEmpty}
                removeLabel={c.removeOption}
              />
            </div>
          </div>

          {active && (
            <div className="catalog__footer">
              <GhostButton label={c.clear} onClick={clearAll} />
            </div>
          )}
        </AppCard>

        <div style={{ marginTop: hp(3) }}>
          <Fetched result={result}>
            {(docs) =>
              docs.length ? (
                <>
                  <p className="count-line" style={AppText.body({ percent: 1.6, color: 'var(--color-primary)' })} aria-live="polite">
                    {fill(c.count, { n: num(docs.length) })}
                  </p>
                  <ul className="card-grid">
                    {docs.map((doc) => (
                      <li key={doc.id}>
                        <CareerCard career={doc} />
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <EmptyState title={c.empty} />
              )
            }
          </Fetched>
        </div>
      </div>
    </div>
  );
}

function CareerCard({ career }) {
  const { s, num } = useLang();
  const c = s.catalog;
  return (
    <Link to={ROUTES.career(career.id)} className="card-link">
      <AppCard padding={`${hp(2.4)} ${wp(2.6)}`}>
        <h2 style={AppText.display({ percent: 2.4, min: 16, max: 21 })}>{career.name}</h2>
        <div className="chip-row" style={{ marginTop: hp(1) }}>
          {career.branch && <AppChip label={career.branch} fontPercent={1.4} />}
          {career.stability && <AppChip label={career.stability} variant="secondary" fontPercent={1.4} />}
        </div>
        {typeof career.salary === 'number' && (
          <p style={{ ...AppText.body({ percent: 1.6, color: 'var(--color-primary)' }), marginTop: hp(1) }}>
            {fill(c.avgSalary, { amount: fill(s.common.iqd, { amount: num(career.salary) }) })}
          </p>
        )}
      </AppCard>
    </Link>
  );
}
