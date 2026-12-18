import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('../ios-native/YHUApp.swiftpm/Features/Academy/YHUAcademyCoachView.swift', import.meta.url), 'utf8');
const send = source.split('private func send() async {')[1];

test('native Coach renders the confirmed POST reply without refetching history', () => {
  assert.match(send, /method: "POST"/);
  assert.match(send, /messages\.append\(contentsOf: \[\s*Message\([^\n]+role: "user", text: text\),\s*Message\([^\n]+role: "assistant", text: response\)/);
  assert.doesNotMatch(send, /requestObject\(historyRoute|messages = try decode/);
});

test('native Coach keeps failed drafts and requires history refresh after failure', () => {
  assert.match(send, /guard !response\.isEmpty[^\n]+\n\s*draft = ""/);
  assert.match(send, /catch \{\s*guard sessionIsCurrent\(boundToken\) else \{ return \}\s*needsReload = true/);
  assert.match(source, /requestObject\(historyRoute/);
});
