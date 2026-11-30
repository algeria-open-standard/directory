// Written by scripts/sync-standard.mjs from the repository of the standard. Do not edit.
export interface StandardFormat {
  id: string
  extension: string
  version: string
  status: string
  title: { en: string; ar: string }
  path: string
}

export interface StandardParty {
  name: string
  nameAr: string
  nif: string
  rc: string
  commune: string
  communeAr: string
}

/** One published example, as its file holds it: an invoice, the digest of its part and the key that sealed it. */
export interface StandardInvoice {
  file: string
  number: string
  issuedOn: string
  seller: StandardParty
  buyer: StandardParty
  lines: { designation: string; designationAr: string; quantity: string; unitPrice: string; amount: string }[]
  vatRate: string
  totals: { excludingTax: string; tax: string; includingTax: string }
  digest: string
  key: string
  anatomy: StandardAnatomy
}

/** The same example opened up: what the archive holds, the header of its segment, its seal and the fingerprint of that seal. */
export interface StandardAnatomy {
  mediaType: string
  entries: { name: string; size: number }[]
  header: { aos: string; format: { id: string; version: string; profile?: string }; sequence: number; createdAt: string; issuer: string; previous: unknown; part: { path: string; size: number; digest: string } }
  seal: { alg: string; typ: string; kid: string; aosKind: string; aosRole: string }
  signature: string
  fingerprint: string
}

export const standard: { core: string; seals: string; formats: StandardFormat[]; findings: number; examples: number; example: { command: string; lines: string[] }; invoice: StandardInvoice } = {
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
  "examples": 43,
  "example": {
    "command": "aos verify ATL-2026-0042.invoice --trust trust.json",
    "lines": [
      "ATL-2026-0042.invoice: valid, sealed  (integrity intact, chain complete, origin known)",
      "",
      "segment 1  SARL Atlas Conseil  2026-06-15T10:00:00Z  [first, sealed]",
      "  seal valid  key 4qe6Wy0zTEqxNYqpYDzp98xeRibXYfR_NvdCpnbyVHI  T1 trusted (SARL Atlas Conseil, direct)",
      "    time declared",
      "  intact   parts/document.json"
    ]
  },
  "invoice": {
    "file": "ATL-2026-0042.invoice",
    "number": "ATL-2026-0042",
    "issuedOn": "2026-06-15",
    "seller": {
      "name": "SARL Atlas Conseil",
      "nameAr": "ش.ذ.م.م أطلس للاستشارة",
      "nif": "000016000000001",
      "rc": "16/00-0000001B23",
      "commune": "Bir Mourad Raïs",
      "communeAr": "بئر مراد رايس"
    },
    "buyer": {
      "name": "EURL Numidia Tech",
      "nameAr": "ش.ش.و.ذ.م.م نوميديا تك",
      "nif": "000031000000002",
      "rc": "31/00-0000002B26",
      "commune": "Oran",
      "communeAr": "وهران"
    },
    "lines": [
      {
        "designation": "Mission de conseil en organisation comptable, juin 2026",
        "designationAr": "مهمة استشارة في التنظيم المحاسبي، جوان 2026",
        "quantity": "2",
        "unitPrice": "40000.00",
        "amount": "80000.00"
      },
      {
        "designation": "Formation des équipes au système comptable financier",
        "designationAr": "تكوين الفرق على النظام المحاسبي المالي",
        "quantity": "1",
        "unitPrice": "20000.00",
        "amount": "20000.00"
      }
    ],
    "vatRate": "19",
    "totals": {
      "excludingTax": "100000.00",
      "tax": "19000.00",
      "includingTax": "119000.00"
    },
    "digest": "sha-256:348a73c9b25987c4dd0ce139386273ad2f7fa57a3cba14864aeb835e62575ec6",
    "key": "4qe6Wy0zTEqxNYqpYDzp98xeRibXYfR_NvdCpnbyVHI",
    "anatomy": {
      "mediaType": "application/vnd.aos.invoice+zip",
      "entries": [
        {
          "name": "mimetype",
          "size": 31
        },
        {
          "name": "segments/0001/segment.json",
          "size": 828
        },
        {
          "name": "segments/0001/seals.json",
          "size": 449
        },
        {
          "name": "segments/0001/parts/document.json",
          "size": 3819
        }
      ],
      "header": {
        "aos": "0.2",
        "format": {
          "id": "invoice",
          "version": "0.1",
          "profile": "trade-document"
        },
        "sequence": 1,
        "createdAt": "2026-06-15T10:00:00Z",
        "issuer": "SARL Atlas Conseil",
        "previous": null,
        "part": {
          "path": "parts/document.json",
          "size": 3819,
          "digest": "sha-256:348a73c9b25987c4dd0ce139386273ad2f7fa57a3cba14864aeb835e62575ec6"
        }
      },
      "seal": {
        "alg": "EdDSA",
        "typ": "aos-seal+jws",
        "kid": "4qe6Wy0zTEqxNYqpYDzp98xeRibXYfR_NvdCpnbyVHI",
        "aosKind": "seal",
        "aosRole": "issuer"
      },
      "signature": "0kM2o7rTRABY_SSxO0lVcu4Kk6U7EQxNt6Ywbq5XwVqMpsIoQ6ldj2uCHxz-fY5Cv28WCU26H8YldJSjobgCCg",
      "fingerprint": "sha-256:419796e1dc286a3e2b63464d29365f0070f9e7ce32d7ec1bd4db8fe438ef95c9"
    }
  }
}
