// Written by scripts/sync-standard.mjs from the repository of the standard. Do not edit.
export interface StandardFormat {
  id: string
  extension: string
  version: string
  status: string
  title: { en: string; ar: string }
  path: string
}

export const standard: { core: string; seals: string; formats: StandardFormat[]; findings: number; example: { command: string; lines: string[] } } = {
  "core": "0.2",
  "seals": "0.3",
  "formats": [
    {
      "id": "hr",
      "extension": ".hr",
      "version": "0.2",
      "status": "draft",
      "title": {
        "en": "Human resources and payroll",
        "ar": "الموارد البشرية والأجور"
      },
      "path": "formats/hr"
    },
    {
      "id": "firm",
      "extension": ".firm",
      "version": "0.1",
      "status": "draft",
      "title": {
        "en": "Company card",
        "ar": "بطاقة المؤسسة"
      },
      "path": "formats/firm"
    },
    {
      "id": "books",
      "extension": ".books",
      "version": "0.1",
      "status": "draft",
      "title": {
        "en": "Accounting books",
        "ar": "الدفاتر المحاسبية"
      },
      "path": "formats/books"
    },
    {
      "id": "invoice",
      "extension": ".invoice",
      "version": "0.1",
      "status": "draft",
      "title": {
        "en": "Invoice",
        "ar": "الفاتورة"
      },
      "path": "formats/invoice"
    }
  ],
  "findings": 85,
  "example": {
    "command": "aos verify amine-benali-2026-witnessed.hr --trust trust.json",
    "lines": [
      "amine-benali-2026-witnessed.hr: valid, sealed  (integrity intact, chain complete, origin known)",
      "",
      "segment 1  SARL Atlas Conseil  2026-06-30T15:00:00Z  [first, sealed]",
      "  seal valid  key 4qe6Wy0zTEqxNYqpYDzp98xeRibXYfR_NvdCpnbyVHI  T1 trusted (SARL Atlas Conseil, direct)",
      "    time proven by AOS test directory at 2026-06-30T15:00:07Z (entry 2 of its log)",
      "  intact   parts/identity.json",
      "  intact   parts/employment.json",
      "  intact   parts/payroll/2026.json",
      "  intact   parts/leave.json",
      "  intact   parts/documents.json",
      "  intact   files/work-certificate.pdf",
      "  payslips of: 2026-05, 2026-06"
    ]
  }
}
