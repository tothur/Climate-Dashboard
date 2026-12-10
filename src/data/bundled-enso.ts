import type { EnsoOutlook } from "../domain/model";

export const BUNDLED_ENSO_OUTLOOK: EnsoOutlook | null = {
  "issuedDate": "2026-12-10",
  "alertStatus": "El Nino Advisory",
  "synopsis": "A strong-to-very strong El Nino is likely through January-March 2027 (remaining greater than an 81% chance), before weakening through the Northern Hemisphere spring.",
  "sourceLabel": "NOAA CPC ENSO Probabilities",
  "sourceUrl": "https://www.cpc.ncep.noaa.gov/products/analysis_monitoring/enso/roni/probabilities/",
  "nextThreeMonths": {
    "condition": "el_nino",
    "probability": 100,
    "targetLabel": "December 2026-February 2027"
  },
  "nextSixMonths": {
    "condition": "el_nino",
    "probability": 85,
    "targetLabel": "March-May 2027"
  },
  "seasons": [
    {
      "season": "NDJ",
      "year": 2026,
      "laNina": 0,
      "neutral": 0,
      "elNino": 100
    },
    {
      "season": "DJF",
      "year": 2027,
      "laNina": 0,
      "neutral": 0,
      "elNino": 100
    },
    {
      "season": "JFM",
      "year": 2027,
      "laNina": 0,
      "neutral": 0,
      "elNino": 100
    },
    {
      "season": "FMA",
      "year": 2027,
      "laNina": 0,
      "neutral": 1,
      "elNino": 99
    },
    {
      "season": "MAM",
      "year": 2027,
      "laNina": 0,
      "neutral": 15,
      "elNino": 85
    },
    {
      "season": "AMJ",
      "year": 2027,
      "laNina": 1,
      "neutral": 58,
      "elNino": 41
    },
    {
      "season": "MJJ",
      "year": 2027,
      "laNina": 12,
      "neutral": 72,
      "elNino": 16
    },
    {
      "season": "JJA",
      "year": 2027,
      "laNina": 35,
      "neutral": 58,
      "elNino": 7
    },
    {
      "season": "JAS",
      "year": 2027,
      "laNina": 51,
      "neutral": 44,
      "elNino": 5
    }
  ]
};
