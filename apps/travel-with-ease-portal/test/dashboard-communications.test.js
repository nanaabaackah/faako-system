import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source=path=>readFileSync(new URL("../src/"+path,import.meta.url),"utf8");
test("dashboard email history links preserve status filters and existing permissions",()=>{
  const dashboard=source("components/Dashboard.jsx"),app=source("App.jsx"),templates=source("components/EmailTemplates.jsx"),history=source("components/CommunicationHistory.jsx");
  assert.match(dashboard,/permissions\.includes\("templates.manage"\)/);
  assert.match(dashboard,/communications\?status=failed&limit=5/);
  assert.match(dashboard,/onNavigate\("templates", \{ view: "history", status: "failed" \}\)/);
  assert.match(dashboard,/failedEmails\.data\.items\.map/);
  assert.doesNotMatch(dashboard,/Email delivery indicators/);
  assert.match(app,/initialEmailStatus=\{destination.status\}/);
  assert.match(templates,/initialStatus=\{initialEmailStatus\}/);
  assert.match(history,/statuses.includes\(initialStatus\)/);
  assert.match(dashboard,/label: "Accepted proposals"/);
  assert.match(dashboard,/label: "Packs sent"/);
  assert.doesNotMatch(dashboard,/label: "(?:Awaiting review|Approved proposals|Approved packs|Packs in preparation)"/);
  const actions = dashboard.match(/const quickActions = \[([\s\S]*?)\]\.filter/)[1];
  assert.equal((actions.match(/destination:/g)||[]).length,3);
  assert.match(actions,/destination: "plans"/);
  assert.match(actions,/destination: "packs"/);
  assert.match(actions,/destination: "content"/);
});
test("message history is collapsible on a record and stays open on the central page",()=>{
  const history=source("components/CommunicationHistory.jsx");
  assert.match(history,/<HistoryDisclosure title="Message history" count=\{count\}>/);
  assert.doesNotMatch(history,/initiallyOpen/);
  assert.match(history,/if\(central\)return <section/);
});
