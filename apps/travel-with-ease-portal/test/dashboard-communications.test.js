import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source=path=>readFileSync(new URL("../src/"+path,import.meta.url),"utf8");
test("dashboard email history links preserve status filters and existing permissions",()=>{
  const dashboard=source("components/Dashboard.jsx"),app=source("App.jsx"),templates=source("components/EmailTemplates.jsx"),history=source("components/CommunicationHistory.jsx");
  assert.match(dashboard,/permissions\.includes\("templates.manage"\)/);
  assert.match(dashboard,/onNavigate\("templates",\{view:"history",status:metric.status\}\)/);
  assert.match(app,/initialEmailStatus=\{destination.status\}/);
  assert.match(templates,/initialStatus=\{initialEmailStatus\}/);
  assert.match(history,/statuses.includes\(initialStatus\)/);
  assert.match(dashboard,/label: "Accepted proposals"/);
  assert.match(dashboard,/label: "Approved packs"/);
});