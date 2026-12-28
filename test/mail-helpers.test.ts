import { describe, expect, it } from "vitest"
import { readAuthResults } from "@/server/mail/auth-results"
import { routingLocalPart, splitAddress, flattenAddresses } from "@/server/mail/address"
import { makeSnippet, normalizeSubject, parseReferences } from "@/server/mail/text"
import { referencedCids } from "@/server/mail/render"
import { buildFtsQuery, toFtsQuery } from "@/server/mail/search"

const header = (value: string) => ({ key: "authentication-results", originalKey: "Authentication-Results", value })

describe("readAuthResults", () => {
  it("reads verdicts from Cloudflare's header", () => {
    const v = readAuthResults([
      header(
        "mx.cloudflare.net; dkim=pass header.d=gmail.com header.s=x; dmarc=pass header.from=gmail.com policy.dmarc=none; spf=none (no SPF) smtp.helo=a; spf=pass (ok) smtp.mailfrom=b@gmail.com",
      ),
    ])
    expect(v).toEqual({ spf: "pass", dkim: "pass", dmarc: "pass" })
  })

  it("ignores headers from other servers", () => {
    expect(readAuthResults([header("evil.example; dmarc=pass")])).toEqual({ spf: null, dkim: null, dmarc: null })
  })

  it("only trusts the topmost header", () => {
    const v = readAuthResults([
      header("mx.cloudflare.net; dmarc=fail header.from=bank.com"),
      header("mx.cloudflare.net; dmarc=pass header.from=bank.com"),
    ])
    expect(v.dmarc).toBe("fail")
  })
})

describe("addresses", () => {
  it("strips plus tags and lowercases", () => {
    expect(routingLocalPart("Ana+News")).toBe("ana")
    expect(splitAddress("Ana@Example.COM")).toEqual({ local: "ana", domain: "example.com" })
    expect(splitAddress("nope")).toBeNull()
  })

  it("flattens groups", () => {
    expect(
      flattenAddresses([
        { name: "Team", group: [{ name: "A", address: "A@x.com" }] },
        { name: "", address: "b@x.com" },
      ]),
    ).toEqual([
      { name: "A", address: "a@x.com" },
      { name: "", address: "b@x.com" },
    ])
  })
})

describe("text helpers", () => {
  it("normalizes reply prefixes", () => {
    expect(normalizeSubject("Re: RE: Fwd:  Hello   World")).toBe("hello world")
    expect(normalizeSubject("AW: [2]: Test")).toBe("[2]: test")
    expect(normalizeSubject(undefined)).toBe("")
  })

  it("drops quoted text from snippets", () => {
    const s = makeSnippet("Thanks, works!\n\nOn Mon, Bob wrote:\n> old stuff")
    expect(s).toBe("Thanks, works!")
  })

  it("parses references", () => {
    expect(parseReferences("<a@x> <b@y>\r\n <c@z>")).toEqual(["<a@x>", "<b@y>", "<c@z>"])
    expect(parseReferences(undefined)).toEqual([])
  })

  it("builds safe FTS queries", () => {
    expect(toFtsQuery('invoice "OR" NEAR(x')).toBe('"invoice"* "or"* "near"* "x"*')
    expect(toFtsQuery("  ")).toBeNull()
  })
})

describe("buildFtsQuery", () => {
  it("combines text and column filters with AND", () => {
    expect(buildFtsQuery({ text: ["invoice", "march"], from: ["bob@x.com"], to: [], subject: ["q1"] })).toBe(
      '("invoice"* "march"*) AND sender : ("bob@x.com"*) AND subject : ("q1"*)',
    )
  })

  it("returns null when nothing is searchable", () => {
    expect(buildFtsQuery({ text: ["!!"], from: ["@@"], to: [], subject: [] })).toBeNull()
  })
})

describe("referencedCids", () => {
  it("finds images shown inside the message", () => {
    const html = `<img src="cid:logo@x"><img src='CID:photo.1'><div style="background:url(cid:bg)"></div>`
    expect([...referencedCids(html)]).toEqual(["logo@x", "photo.1", "bg"])
  })

  it("handles messages without HTML", () => {
    expect(referencedCids(null).size).toBe(0)
  })
})
