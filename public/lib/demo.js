import {
  evaluate
} from './evidence.js';
export function sample() {
  const date = '2026-12-01T12:00:00Z',
    options = [{
      id: 'o1',
      name: 'Alder Studio',
      url: ''
    }, {
      id: 'o2',
      name: 'Juniper Loft',
      url: ''
    }];
  const sources = [{
      id: 's1',
      optionId: 'o1',
      title: 'Alder Studio · example lease sheet',
      category: 'Sample listing',
      excerpt: 'Monthly rent: USD 1050; Floor area: 465 sq ft; Security deposit: USD 700; Lease term: 12 months; One-way commute: 12 minutes.'
    },
    {
      id: 's2',
      optionId: 'o2',
      title: 'Juniper Loft · example lease sheet',
      category: 'Sample listing',
      excerpt: 'Monthly rent: USD 1250; Floor area: 640 sq ft; Security deposit: USD 900; Lease term: 12 months; One-way commute: 24 minutes.'
    },
    {
      id: 's3',
      optionId: 'o1',
      title: 'Alder Studio · fictional resident note',
      category: 'Sample experience',
      excerpt: 'I like being able to walk to campus, but my desk takes up most of the living room.'
    },
    {
      id: 's4',
      optionId: 'o2',
      title: 'Juniper Loft · fictional resident note',
      category: 'Sample experience',
      excerpt: 'There is room for a separate desk. I would budget more time for the walk in winter.'
    }
  ].map(s => ({
    ...s,
    url: '',
    retrieved: date,
    published: date.slice(0, 10)
  }));
  return {
    version: 1,
    id: 'sample-housing',
    mode: 'demo',
    title: 'Alder Studio vs Juniper Loft',
    profile: 'housing',
    date,
    options,
    sources,
    rows: evaluate(options, 'housing', sources, date),
    highStakes: false,
    highlights: [],
    warnings: [
      'Both commute times assume a walk to the same campus entrance. Rent excludes utilities. All listings and experiences in this report are fictional.'
    ],
    context: 'A student choosing a home within walking distance of campus.',
    requirements: ''
  };
}
