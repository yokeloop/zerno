// SigV4 against the worked examples of the AWS docs ("Signature Calculations
// for the Authorization Header", S3 API reference, and "Deriving the signing
// key"), and the client over a fake fetch: path-style URLs, the headers sent,
// a 404 read as null, LIST pagination.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_SHA256, authorization, parseList, s3Client, sha256Hex, signingKey, uriEncode, type Fetch } from "../src/s3.ts";

const cred = { accessKey: "AKIAIOSFODNN7EXAMPLE", secretKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", region: "us-east-1" };
const DATE = "20130524T000000Z";
const sig = (auth: string) => /Signature=([0-9a-f]+)/.exec(auth)![1];

test("signingKey: the AWS docs example", () => {
  const key = signingKey("wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY", "20120215", "us-east-1", "iam");
  assert.equal(key.toString("hex"), "f4780e2d9f65fa895f9c67b32ce1baf0b0d8a43505a000a1a9e090d414db404d");
});

test("authorization: GET Object with Range", () => {
  const auth = authorization(cred, {
    method: "GET",
    url: new URL("https://examplebucket.s3.amazonaws.com/test.txt"),
    headers: { host: "examplebucket.s3.amazonaws.com", range: "bytes=0-9", "x-amz-content-sha256": EMPTY_SHA256, "x-amz-date": DATE },
    payloadHash: EMPTY_SHA256,
    amzDate: DATE,
  });
  assert.match(auth, /Credential=AKIAIOSFODNN7EXAMPLE\/20130524\/us-east-1\/s3\/aws4_request,SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,/);
  assert.equal(sig(auth), "f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41");
});

test("authorization: PUT Object with a body and an encoded $ in the key", () => {
  const body = "Welcome to Amazon S3.";
  const hash = sha256Hex(body);
  assert.equal(hash, "44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072");
  const auth = authorization(cred, {
    method: "PUT",
    url: new URL("https://examplebucket.s3.amazonaws.com/test$file.text"),
    headers: {
      host: "examplebucket.s3.amazonaws.com",
      date: "Fri, 24 May 2013 00:00:00 GMT",
      "x-amz-date": DATE,
      "x-amz-storage-class": "REDUCED_REDUNDANCY",
      "x-amz-content-sha256": hash,
    },
    payloadHash: hash,
    amzDate: DATE,
  });
  assert.equal(sig(auth), "98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd");
});

test("authorization: GET Bucket with a query, and a valueless one", () => {
  const h = { host: "examplebucket.s3.amazonaws.com", "x-amz-content-sha256": EMPTY_SHA256, "x-amz-date": DATE };
  const list = authorization(cred, { method: "GET", url: new URL("https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J"), headers: h, payloadHash: EMPTY_SHA256, amzDate: DATE });
  assert.equal(sig(list), "34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7");
  const life = authorization(cred, { method: "GET", url: new URL("https://examplebucket.s3.amazonaws.com/?lifecycle"), headers: h, payloadHash: EMPTY_SHA256, amzDate: DATE });
  assert.equal(sig(life), "fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543");
});

test("uriEncode: unreserved kept, the rest upper-case %XX, slash only on request", () => {
  assert.equal(uriEncode("a b+$/~é"), "a%20b%2B%24%2F~%C3%A9");
  assert.equal(uriEncode("posts/003-x/01 a.jpg", true), "posts/003-x/01%20a.jpg");
});

function fakeFetch(responses: Array<{ status: number; body?: string }>) {
  const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];
  const f: Fetch = async (url, init) => {
    calls.push({ url: url.toString(), method: init.method, headers: init.headers, body: init.body ? Buffer.from(init.body).toString() : undefined });
    const r = responses.shift() ?? { status: 200, body: "" };
    return new Response(r.body ?? "", { status: r.status });
  };
  return { f, calls };
}

const client = (f: Fetch) =>
  s3Client({ endpoint: "https://s3.example/", bucket: "photo", accessKey: "MADEUPKEY", secretKey: "made-up-secret", fetch: f, now: () => new Date("2026-10-21T00:00:00Z") });

test("s3Client: path-style PUT with content type and signed hash; secret never sent", async () => {
  const { f, calls } = fakeFetch([{ status: 200 }]);
  await client(f).put("posts/003-x/post.json", "{}", "application/json");
  assert.equal(calls[0].url, "https://s3.example/photo/posts/003-x/post.json");
  assert.equal(calls[0].method, "PUT");
  assert.equal(calls[0].headers["content-type"], "application/json");
  assert.equal(calls[0].headers["x-amz-content-sha256"], sha256Hex("{}"));
  assert.equal(calls[0].headers["x-amz-date"], "20261021T000000Z");
  assert.match(calls[0].headers.Authorization, /SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date,/);
  assert.ok(!JSON.stringify(calls).includes("made-up-secret"));
});

test("s3Client: GET 404 is null, other errors carry the S3 code but no key material", async () => {
  const { f } = fakeFetch([{ status: 404 }, { status: 403, body: "<Error><Code>SignatureDoesNotMatch</Code></Error>" }]);
  const c = client(f);
  assert.equal(await c.get("posts/x/post.json"), null);
  await assert.rejects(c.get("posts/x/post.json"), (e: Error) => /HTTP 403 SignatureDoesNotMatch/.test(e.message) && !e.message.includes("made-up-secret"));
});

test("s3Client: LIST follows continuation tokens", async () => {
  const page1 = `<ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>t&amp;1</NextContinuationToken>
    <Contents><Key>posts/003-x/post.json</Key><LastModified>2026-10-20T01:00:00.000Z</LastModified><Size>10</Size></Contents></ListBucketResult>`;
  const page2 = `<ListBucketResult><IsTruncated>false</IsTruncated>
    <Contents><Key>posts/004-y/01-a.jpg</Key><LastModified>2026-10-20T02:00:00.000Z</LastModified><Size>20</Size></Contents></ListBucketResult>`;
  const { f, calls } = fakeFetch([{ status: 200, body: page1 }, { status: 200, body: page2 }]);
  const all = await client(f).list("posts/");
  assert.deepEqual(all.map((o) => o.key), ["posts/003-x/post.json", "posts/004-y/01-a.jpg"]);
  assert.equal(all[1].size, 20);
  assert.match(calls[0].url, /\/photo\?list-type=2&prefix=posts%2F$/);
  assert.match(calls[1].url, /continuation-token=t%261/);
  assert.equal(parseList("<x/>").next, null);
});
