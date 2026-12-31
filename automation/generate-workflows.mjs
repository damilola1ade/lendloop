import { writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
const directory = new URL("workflows/", import.meta.url);
const signerCredential = {
  httpHeaderAuth: { id: "LendLoopSignerV1", name: "LendLoop Private Signer" },
};
const webhookCredential = {
  httpHeaderAuth: { id: "LendLoopWebhookV1", name: "LendLoop Private Webhook" },
};
function node(name, type, typeVersion, parameters, position, extra = {}) {
  return {
    id: name.replace(/\W/g, ""),
    name,
    type: "n8n-nodes-base." + type,
    typeVersion,
    parameters,
    position,
    ...extra,
  };
}
const code = (name, source, position) =>
  node(name, "code", 2, { jsCode: source }, position);
function http(name, operation, jsonBody, position, extra = {}) {
  return node(
    name,
    "httpRequest",
    4.5,
    {
      method: "POST",
      url: "http://signer:8787/operations/" + operation,
      authentication: "genericCredentialType",
      genericAuthType: "httpHeaderAuth",
      sendBody: true,
      specifyBody: "json",
      jsonBody,
      options: {
        timeout: 10000,
        redirect: { redirect: { followRedirects: false } },
        response: { response: { responseFormat: "json" } },
      },
    },
    position,
    { credentials: signerCredential, ...extra },
  );
}
const ifNode = (name, expression, position) =>
  node(
    name,
    "if",
    2.2,
    {
      conditions: {
        options: { caseSensitive: true, typeValidation: "strict", version: 2 },
        conditions: [
          {
            id: name,
            leftValue: expression,
            rightValue: true,
            operator: { type: "boolean", operation: "true", singleValue: true },
          },
        ],
        combinator: "and",
      },
      options: {},
    },
    position,
  );
function graph(id, name, nodes, edges, errorWorkflow) {
  const connections = {};
  for (const [from, to, output = 0] of edges) {
    const main = (connections[from] ??= { main: [] }).main;
    while (main.length <= output) main.push([]);
    main[output].push({ node: to, type: "main", index: 0 });
  }
  return {
    id,
    name,
    active: false,
    nodes,
    connections,
    versionId: randomUUID(),
    settings: {
      executionOrder: "v1",
      timezone: "UTC",
      saveDataErrorExecution: "none",
      saveDataSuccessExecution: "none",
      saveExecutionProgress: false,
      saveManualExecutions: false,
      ...(errorWorkflow ? { errorWorkflow } : {}),
    },
    pinData: {},
    tags: [],
  };
}
const notification = graph(
  "LendLoopNotifyV1",
  "LendLoop · Request notifications",
  [
    node(
      "Signed event",
      "webhook",
      2.1,
      {
        httpMethod: "POST",
        path: "lendloop-events",
        authentication: "headerAuth",
        responseMode: "responseNode",
        options: {},
      },
      [0, 0],
      { webhookId: "lendloop-events", credentials: webhookCredential },
    ),
    code(
      "Select template",
      `const event = $json.body;
const templates = { 'request.created': 'created', 'request.approved': 'approved', 'request.declined': 'declined', 'request.cancelled': 'cancelled', 'request.expired': 'expired', 'loan.returned': 'returned' };
if (!event || event.v !== 1 || typeof event.eventId !== 'string' || !Object.hasOwn(templates, event.kind) || Object.keys(event).sort().join() !== 'eventId,kind,v') throw new Error('INVALID_EVENT');
return [{json:{v:1,eventId:event.eventId,template:templates[event.kind]}}];`,
      [250, 0],
    ),
    http(
      "Log notification",
      "notification",
      "={{ JSON.stringify($json) }}",
      [500, 0],
    ),
    code(
      "Verify receipt",
      `if ($json.v !== 1 || $json.result !== 'delivered' || typeof $json.receipt !== 'string' || $json.eventId !== $('Select template').item.json.eventId) throw new Error('INVALID_RECEIPT');
return [{json:$json}];`,
      [750, 0],
    ),
    node(
      "Confirm delivery",
      "respondToWebhook",
      1.4,
      {
        respondWith: "json",
        responseBody: "={{ $json }}",
        options: { responseCode: 200 },
      },
      [1000, 0],
    ),
  ],
  [
    ["Signed event", "Select template"],
    ["Select template", "Log notification"],
    ["Log notification", "Verify receipt"],
    ["Verify receipt", "Confirm delivery"],
  ],
  "LendLoopErrorV1",
);

const overdue = graph(
  "LendLoopOverdueV1",
  "LendLoop · Daily overdue reminders",
  [
    node(
      "Every day at 09 UTC",
      "scheduleTrigger",
      1.4,
      {
        rule: {
          interval: [{ field: "cronExpression", expression: "0 0 9 * * *" }],
        },
      },
      [0, 0],
    ),
    node("Manual test", "manualTrigger", 1, {}, [0, 180]),
    code(
      "Initialize run",
      `return [{json:{v:1,key:'overdue_'+String($execution.id).replace(/[^a-zA-Z0-9_-]/g,''),startedAt:Date.now(),pages:0,eligible:0,delivered:0,skipped:0,failed:0,cursor:null,day:null}}];`,
      [240, 0],
    ),
    code("Page state", "return $input.all();", [460, 0]),
    http(
      "Fetch overdue page",
      "page",
      "={{ JSON.stringify({v:1,cursor:$json.cursor,limit:50}) }}",
      [680, 0],
    ),
    code(
      "Prepare page items",
      `const state = {...$('Page state').item.json};
const page = $json;
if (page.v !== 1 || !Array.isArray(page.items) || typeof page.boardDate !== 'string' || !(page.nextCursor === null || typeof page.nextCursor === 'string')) throw new Error('INVALID_PAGE');
if (state.day && state.day !== page.boardDate) throw new Error('STALE_BOARD_DAY');
state.day = page.boardDate; state.cursor = page.nextCursor; state.pages++; state.eligible += page.items.length;
return (page.items.length ? page.items : [{ref:null}]).map(item=>({json:{ref:item.ref,state,newPage:true}}));`,
      [900, 0],
    ),
    node(
      "Loop over reminders",
      "splitInBatches",
      3,
      { batchSize: 1, options: { reset: "={{ $json.newPage === true }}" } },
      [1120, 0],
    ),
    ifNode("Has reminder", "={{ typeof $json.ref === 'string' }}", [1340, 160]),
    http(
      "Deliver reminder",
      "reminder",
      "={{ JSON.stringify({v:1,ref:$json.ref,boardDate:$json.state.day,template:'overdue'}) }}",
      [1560, 100],
      {
        onError: "continueRegularOutput",
        retryOnFail: true,
        maxTries: 3,
        waitBetweenTries: 10000,
      },
    ),
    code(
      "Classify outcome",
      `const result = $json.result;
const outcome = ['delivered','already_delivered'].includes(result) ? 'delivered' : ['skipped_returned','skipped_ineligible','skipped_stale_day'].includes(result) ? 'skipped' : 'failed';
return [{json:{outcome}}];`,
      [1780, 100],
    ),
    code("Empty page", "return [{json:{outcome:'empty'}}];", [1560, 300]),
    code(
      "Collect page outcomes",
      `const state = {...$('Prepare page items').first().json.state};
for (const item of $input.all()) { const outcome=item.json.outcome; if (['delivered','skipped','failed'].includes(outcome)) state[outcome]++; }
return [{json:state}];`,
      [1340, -160],
    ),
    ifNode(
      "Has another page",
      "={{ typeof $json.cursor === 'string' }}",
      [1560, -160],
    ),
    http(
      "Record run summary",
      "finish",
      "={{ JSON.stringify({v:1,key:$json.key,day:$json.day,startedAt:$json.startedAt,pages:$json.pages,eligible:$json.eligible,delivered:$json.delivered,skipped:$json.skipped,failed:$json.failed}) }}",
      [1780, -240],
      { retryOnFail: true, maxTries: 3, waitBetweenTries: 10000 },
    ),
    code(
      "Check permanent failures",
      `const state=$('Has another page').item.json;
if ($json.result !== 'recorded') throw new Error('SUMMARY_NOT_RECORDED');
if (state.failed > 0) throw new Error('PERMANENT_ITEM_FAILURE');
return [{json:{result:'complete',pages:state.pages,eligible:state.eligible,delivered:state.delivered,skipped:state.skipped,failed:state.failed}}];`,
      [2000, -240],
    ),
  ],
  [
    ["Every day at 09 UTC", "Initialize run"],
    ["Manual test", "Initialize run"],
    ["Initialize run", "Page state"],
    ["Page state", "Fetch overdue page"],
    ["Fetch overdue page", "Prepare page items"],
    ["Prepare page items", "Loop over reminders"],
    ["Loop over reminders", "Collect page outcomes", 0],
    ["Loop over reminders", "Has reminder", 1],
    ["Has reminder", "Deliver reminder", 0],
    ["Has reminder", "Empty page", 1],
    ["Deliver reminder", "Classify outcome"],
    ["Classify outcome", "Loop over reminders"],
    ["Empty page", "Loop over reminders"],
    ["Collect page outcomes", "Has another page"],
    ["Has another page", "Page state", 0],
    ["Has another page", "Record run summary", 1],
    ["Record run summary", "Check permanent failures"],
  ],
  "LendLoopErrorV1",
);

const error = graph(
  "LendLoopErrorV1",
  "LendLoop · Automation error report",
  [
    node("Workflow failed", "errorTrigger", 1, {}, [0, 0]),
    code(
      "Redact error metadata",
      `const source=$json;
const id=source.execution?.id ?? source.trigger?.error?.executionId ?? 'unknown';
const operation=source.workflow?.id === 'LendLoopNotifyV1' ? 'notification' : source.workflow?.id === 'LendLoopOverdueV1' ? 'overdue' : 'unknown';
return [{json:{v:1,execution:String(id).replace(/[^a-zA-Z0-9_-]/g,'').slice(0,100)||'unknown',operation,code:'WORKFLOW_FAILED'}}];`,
      [250, 0],
    ),
    http(
      "Record safe error",
      "error",
      "={{ JSON.stringify($json) }}",
      [500, 0],
    ),
  ],
  [
    ["Workflow failed", "Redact error metadata"],
    ["Redact error metadata", "Record safe error"],
  ],
);
for (const [name, workflow] of [
  ["request-notification", notification],
  ["overdue-reminders", overdue],
  ["automation-error", error],
]) {
  await writeFile(
    new URL(name + ".json", directory),
    JSON.stringify(workflow, null, 2) + "\n",
  );
}
console.log("Generated three credential-free workflow exports.");
