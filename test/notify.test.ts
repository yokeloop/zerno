import assert from "node:assert/strict";
import { test } from "node:test";
import { notify, told, type Deliver } from "../src/notify.ts";

const post = (status: number | null, box: any[]): Deliver => (json) => (box.push(JSON.parse(json)), { status, stderr: "warning\nno route" });

test("notify: a message that does not get through does not stop the job", async () => {
  const box: any[] = [];
  assert.equal(notify({ title: "a" }, post(255, box)), false);
  assert.equal(await told("Job", async () => 5, (n) => ({ title: `${n} done` }), post(null, box)), 5);
  assert.deepEqual(box, [{ title: "a" }, { title: "5 done" }]);
});

test("told: silent when the end is not worth a message, and a failure is told and passed on", async () => {
  const box: any[] = [];
  await told("Job", async () => 1, () => null, post(0, box));
  assert.deepEqual(box, []);
  await assert.rejects(told("Job", async () => { throw new Error("no space"); }, () => null, post(0, box)), /no space/);
  assert.deepEqual(box, [{ title: "Job stopped", text: "no space" }]);
});

test("told: the output of a program does not go into the message", async () => {
  const box: any[] = [];
  await assert.rejects(told("Job", async () => { throw new Error("Command failed: magick /home/x/1.jpg\nmagick: unable to open"); }, () => null, post(0, box)));
  assert.equal(box[0].title, "Job stopped");
  assert.doesNotMatch(box[0].text, /magick|home/);
});
