import type { EnsoOutlook } from "../domain/model";

export const BUNDLED_ENSO_OUTLOOK: EnsoOutlook | null = {
  "issuedDate": "2026-11-12",
  "alertStatus": "El Nino Advisory",
  "synopsis": "El Nino continues to strengthen, with a strong-to-very strong El Nino likely through January-March 2027 (remaining greater than a 79% chance).",
  "sourceLabel": "NOAA CPC ENSO Probabilities",
  "sourceUrl": "https://www.cpc.ncep.noaa.gov/products/analysis_monitoring/enso/roni/probabilities/",
  "nextThreeMonths": {
    "condition": "el_nino",
    "probability": 100,
    "targetLabel": "November 2026-January 2027"
  },
  "nextSixMonths": {
    "condition": "el_nino",
    "probability": 98,
    "targetLabel": "February-April 2027"
  },
  "seasons": [
    {
      "season": "OND",
      "year": 2026,
      "laNina": 0,
      "neutral": 0,
      "elNino": 100
    },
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
      "neutral": 2,
      "elNino": 98
    },
    {
      "season": "MAM",
      "year": 2027,
      "laNina": 0,
      "neutral": 20,
      "elNino": 80
    },
    {
      "season": "AMJ",
      "year": 2027,
      "laNina": 1,
      "neutral": 61,
      "elNino": 38
    },
    {
      "season": "MJJ",
      "year": 2027,
      "laNina": 13,
      "neutral": 75,
      "elNino": 12
    },
    {
      "season": "JJA",
      "year": 2027,
      "laNina": 33,
      "neutral": 61,
      "elNino": 6
    }
  ]
};
