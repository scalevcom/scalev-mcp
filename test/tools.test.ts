import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import { normalizeBusinessSelectorInput } from "../src/businessSelector";
import {
  buildExecuteDestructiveRequest,
  buildExecuteSafeRequest,
  buildGetRequest,
  catalogEndpointCount,
  searchEndpoints,
  type V3Endpoint
} from "../src/catalog";
import { getDocs } from "../src/docs";
import { normalizeExecuteInput } from "../src/executeInput";
import { V3_ENDPOINTS } from "../src/generated/v3Catalog";
import { createScalevMcpServer } from "../src/tools";
import { SCALEV_TOOL_NAMES } from "../src/toolNames";
import type { Env } from "../src/types";

vi.mock("agents/mcp", () => ({
  getMcpAuthContext: () => ({ props: { auth: { token: "test-token", requestId: "req_test" } } })
}));

const env: Env = {
  SCALEV_API_BASE_URL: "https://api.scalev.test",
  SCALEV_OAUTH_ISSUER: "https://api.scalev.test/v3/oauth",
  MCP_RESOURCE_URI: "https://mcp.scalev.test/mcp"
};

const webAnalyticsOperations = [
  ["listWebAnalyticsEntities", "entities"],
  ["listWebAnalyticsStores", "stores"],
  ["listWebAnalyticsPaymentLinks", "payment-links"],
  ["getWebAnalyticsTraffic", "traffic"],
  ["getWebAnalyticsPages", "pages"],
  ["getWebAnalyticsSources", "sources"],
  ["getWebAnalyticsAudience", "audience"],
  ["getWebAnalyticsConversion", "conversion"],
  ["getWebAnalyticsJourney", "journey"],
  ["getWebAnalyticsEntityJourney", "entity-journey"],
  ["getWebAnalyticsEntityFunnel", "entity-funnel"],
  ["getWebAnalyticsSourceRevenue", "source-revenue"],
  ["getWebAnalyticsAdClicks", "ad-clicks"],
  ["getWebAnalyticsOrderFunnel", "order-funnel"],
  ["getWebAnalyticsEngagement", "engagement"]
] as const;

describe("Scalev MCP tools", () => {
  it("exposes the expected MCP tools", () => {
    expect([...SCALEV_TOOL_NAMES]).toEqual([
      "get_me",
      "get_docs",
      "list_skills",
      "get_skill",
      "get_skill_resource",
      "search",
      "get",
      "execute_safe",
      "execute_destructive",
      "list_landing_pages",
      "list_landing_page_tags",
      "get_landing_page",
      "get_landing_page_public_view",
      "create_landing_page",
      "update_landing_page",
      "update_landing_page_tags",
      "delete_landing_page",
      "list_landing_page_displays",
      "create_landing_page_display",
      "validate_landing_page_display",
      "get_landing_page_display",
      "delete_landing_page_display",
      "list_orders",
      "get_order",
      "create_order",
      "update_order",
      "change_order_status",
      "get_order_statistics"
    ]);
  });

  it("registers every public tool with complete connector annotations", () => {
    const server = createScalevMcpServer(env);
    const registeredTools = (
      server as unknown as {
        _registeredTools: Record<
          string,
          {
            title?: string;
            annotations?: {
              title?: string;
              readOnlyHint?: boolean;
              destructiveHint?: boolean;
              idempotentHint?: boolean;
              openWorldHint?: boolean;
            };
          }
        >;
      }
    )._registeredTools;
    const registeredToolEntries = Object.entries(registeredTools);
    const registeredToolNames = registeredToolEntries.map(([name]) => name);

    expect(registeredToolNames).toEqual([...SCALEV_TOOL_NAMES]);

    for (const [name, tool] of registeredToolEntries) {
      expect(tool.title, name).toBeTruthy();
      expect(tool.annotations?.title, name).toBe(tool.title);
      expect(typeof tool.annotations?.readOnlyHint, name).toBe("boolean");
      expect(typeof tool.annotations?.destructiveHint, name).toBe("boolean");
      expect(typeof tool.annotations?.idempotentHint, name).toBe("boolean");
      expect(typeof tool.annotations?.openWorldHint, name).toBe("boolean");
    }

    expect(registeredTools.execute_safe?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true
    });
    expect(registeredTools.execute_destructive?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true
    });
    expect(registeredTools.get_docs?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    });
  });

  it("discovers official skills and loads only the requested release and file without network calls", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "skills-test", version: "1" });
    const server = createScalevMcpServer(env);
    const call = async (name: string, args: Record<string, unknown>) =>
      CallToolResultSchema.parse(await client.callTool({ name, arguments: args }));
    try {
      await server.connect(serverTransport);
      await client.connect(clientTransport);
      const { tools } = await client.listTools();
      for (const name of ["list_skills", "get_skill", "get_skill_resource"]) {
        expect(tools.find(tool => tool.name === name)?.annotations)
          .toMatchObject({ readOnlyHint: true, openWorldHint: false, destructiveHint: false });
      }
      const list = await call("list_skills", {});
      const skills = list.structuredContent?.data as Array<Record<string, string>>;
      expect(skills.map(skill => skill.name)).toContain("scalev-apps");
      const pages = skills.filter(skill => ["scalev-pages", "scalev-landing-pages"].includes(skill.name));
      expect(pages).toHaveLength(1);
      const [page] = pages;
      expect(page.description).toContain("HTML Mode");
      expect(Object.keys(page).sort()).toEqual(["description", "name", "version"]);
      expect((await call("list_skills", { query: "checkout" })).structuredContent?.data).toContainEqual(page);
      const { name, version } = page;
      const skill = (await call("get_skill", { name, version })).structuredContent!;
      for (const alias of ["scalev-pages", "scalev-landing-pages"]) {
        expect((await call("get_skill", { name: alias, version })).structuredContent).toEqual(skill);
        expect((await call("get_skill_resource", { name: alias, version, path: "references/cli.md" })).structuredContent)
          .toMatchObject({ name, version });
        expect((await call("get_skill", { name: alias, version: "stale" })).isError).toBe(true);
      }
      expect(skill.instructions).toContain("Builder");
      expect(skill.resources).toContain("references/checkout.md");
      const read = (path: string) => call("get_skill_resource", { name, version, path });
      const checkout = (await read("references/checkout.md")).structuredContent!;
      expect(checkout.content).toContain("variant_ids");
      expect(checkout.version).toBe(version);
      const asset = await call("get_skill_resource", { name: "scalev-apps", path: "assets/preview.yml" });
      expect(asset.structuredContent?.content).toContain("workflow_dispatch");
      for (const path of ["../scalev-apps/SKILL.md", "references/../SKILL.md", "toString", "https://example.org", "missing"]) {
        expect((await read(path)).isError).toBe(true);
      }
      expect((await call("get_skill", { name: "__proto__" })).isError).toBe(true);
      const stale = await call("get_skill_resource", { name, path: "references/checkout.md", version: "stale" });
      expect(stale.isError).toBe(true);
      expect(JSON.stringify(stale.content)).toContain("version changed");
      expect(searchEndpoints({ query: "createLandingPage" }).data.find(op => op.operation_id === "createLandingPage"))
        .toMatchObject({ recommended_skill: name });
      expect(searchEndpoints({ query: "listHostedApps" }).data.find(op => op.operation_id === "listHostedApps"))
        .toMatchObject({ recommended_skill: "scalev-apps" });
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      await client.close();
      await server.close();
    }
  });

  it("keeps private Preview credentials and OTPs out of MCP", () => {
    for (const endpoint of V3_ENDPOINTS) {
      expect(endpoint.path).not.toMatch(/\/preview-access$|\/custom-phone-verification\/(?:otp|reverse-otp)/);
    }
    for (const endpoint of V3_ENDPOINTS.filter(entry => entry.path.includes("/custom-phone-verification/"))) {
      expect(endpoint).toMatchObject({ operationId: "checkLandingPagePhone", scopes: ["page:update"], method: "POST" });
    }
  });

  it("generates a broad business-authenticated v3 endpoint catalog", () => {
    expect(catalogEndpointCount()).toBeGreaterThan(200);
  });

  it("discovers and builds the two project-scoped signed artifact upload requests", () => {
    const project = "00000000-0000-4000-8000-000000000000";
    const operations = searchEndpoints({ scope: "hosted_app:deploy", limit: 50 }).data;
    const steps = [
      { operation: "createHostedAppArtifactUpload", suffix: "", body: { sha256: "a".repeat(64), size: 56 } },
      { operation: "completeHostedAppArtifactUpload", suffix: "/complete", body: { upload_token: "test-upload-grant" } }
    ];
    for (const { operation, suffix, body } of steps) {
      const endpoint = operations.find((entry) => entry.operation_id === operation);
      expect(endpoint).toMatchObject({
        method: "POST", path_template: `/v3/hosted-apps/{id}/artifact-uploads${suffix}`,
        scopes: ["hosted_app:deploy"], execution_tool: "execute_safe",
        request_body: { required: true, requiredFields: Object.keys(body), contentTypes: ["application/json"] }
      });
      const input = { operation_id: operation, business_unique_id: "BIZ123", path_params: { id: project }, body };
      expect(buildExecuteSafeRequest(input).request).toEqual({
        method: "POST", path: `/v3/hosted-apps/${project}/artifact-uploads${suffix}`,
        businessUniqueId: "BIZ123", body
      });
      expect(() => buildGetRequest(input)).toThrow();
    }
  });

  it("discovers all Web Analytics reports with read scope and bundled guide links", () => {
    const result = searchEndpoints({ scope: "web_analytics:read", limit: 50 });
    expect(result.total_matches).toBe(15);
    expect(result.data.map((endpoint) => endpoint.operation_id).sort()).toEqual(
      webAnalyticsOperations.map(([operation]) => operation).sort()
    );

    for (const endpoint of result.data) {
      expect(endpoint).toMatchObject({
        method: "GET", execution_tool: "get", read_only: true, is_destructive: false,
        scopes: ["web_analytics:read"]
      });
      expect(endpoint.docs_url).toMatch(/^https:\/\/dev\.scalev\.com\/docs\/web-analytics/);
      expect(getDocs({ topic: endpoint.docs_topic }).data[0].url).toBe(endpoint.docs_url);
    }

    const traffic = result.data.find((endpoint) => endpoint.operation_id === "getWebAnalyticsTraffic")!;
    expect(traffic.query_params.filter((param) => param.required).map((param) => param.name)).toEqual(["from", "to"]);
    expect(traffic.query_params.map((param) => param.name)).toEqual(expect.arrayContaining([
      "timezone", "page_host", "page_path", "entity_type", "entity_id", "entity_path", "store_id", "ad_click"
    ]));
    expect(() => buildGetRequest({ operation_id: "getWebAnalyticsTraffic", query: { from: "2026-09-01" } }))
      .toThrow(/Missing required query parameter.*to/);
    expect(() => buildGetRequest({ operation_id: "listWebAnalyticsEntities" }))
      .toThrow(/Missing required query parameter.*entity_type/);
    expect(buildGetRequest({
      operation_id: "listWebAnalyticsEntities", business_unique_id: "BIZ123",
      query: { entity_type: "landing_page", search: "Fall sale", page_size: 10, next_cursor: "opaque+/=" }
    }).request).toEqual({
      method: "GET", businessUniqueId: "BIZ123",
      path: "/v3/web-analytics/entities?entity_type=landing_page&search=Fall+sale&page_size=10&next_cursor=opaque%2B%2F%3D"
    });
  });

  it("discovers revision-guarded customer privacy reads and updates", () => {
    const operations = searchEndpoints({ query: "customer privacy", limit: 50 }).data;
    const read = operations.find((endpoint) => endpoint.operation_id === "getCustomerPrivacySettings");
    const update = operations.find((endpoint) => endpoint.operation_id === "updateCustomerPrivacySettings");
    expect(read).toMatchObject({ method: "GET", execution_tool: "get", scopes: ["business:read"] });
    expect(update).toMatchObject({
      method: "PATCH", execution_tool: "execute_safe", scopes: ["business:update"],
      docs_topic: "customer_privacy_settings",
      request_body: {
        required: true,
        requiredFields: ["analytics_consent_countries", "marketing_consent_countries", "revision"]
      }
    });
    expect(getDocs({ topic: "customer_privacy_settings" }).data[0].content).toContain("revision");
    const body = { revision: 3, analytics_consent_countries: ["ID", "AU"], marketing_consent_countries: ["AU"] };
    expect(buildExecuteSafeRequest({
      operation_id: "updateCustomerPrivacySettings", business_unique_id: "BIZ123", body
    }).request).toEqual({ method: "PATCH", path: "/v3/customer-privacy", businessUniqueId: "BIZ123", body });
  });

  it("reads Apps hosting usage for the selected business and links to the billing guide", () => {
    const operation_id = "getHostedAppsUsage";
    const entry = searchEndpoints({ scope: "hosted_app:read", limit: 50 }).data
      .find((endpoint) => endpoint.operation_id === operation_id);
    expect(entry).toMatchObject({
      method: "GET", execution_tool: "get", scopes: ["hosted_app:read"], docs_topic: "apps_hosting_billing",
      query_params: [expect.objectContaining({ name: "month", required: false })]
    });
    expect(getDocs({ topic: entry!.docs_topic }).data[0].content).toContain("100,000");
    const input = { operation_id, business_unique_id: "BIZ123" };
    expect(buildGetRequest(input).request.path).toBe("/v3/hosted-apps/usage");
    expect(buildGetRequest({ ...input, query: { month: "2026-11" } }).request).toEqual({
      method: "GET", path: "/v3/hosted-apps/usage?month=2026-11", businessUniqueId: "BIZ123"
    });
  });

  it("keeps hosted Git, file, deployment and schedule operations scoped to the selected project", () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const business_unique_id = "BIZ123";
    const path_params = { id, env: "preview", name: "daily" };
    const root = "/v3/hosted-apps/" + id;
    const deployment_id = "00000000-0000-4000-8000-000000000002";
    for (const [operation_id, suffix] of [
      ["getHostedDeployment", ""], ["getHostedDeploymentDiagnostics", "/diagnostics"]
    ]) {
      expect(buildGetRequest({ operation_id, business_unique_id, path_params: { id, deployment_id } }).request)
        .toEqual({ method: "GET", businessUniqueId: business_unique_id, path: root + "/deployments/" + deployment_id + suffix });
    }
    expect(buildGetRequest({ operation_id: "getHostedAppGitSource", business_unique_id, path_params: { id } }).request.path)
      .toBe(root + "/git");
    expect(buildGetRequest({ operation_id: "listHostedScheduleRuns", business_unique_id, path_params }).request.path)
      .toBe(root + "/environments/preview/schedules/daily/runs");
    const body = { idempotency_key: "manual-1" };
    expect(buildExecuteSafeRequest({ operation_id: "runHostedSchedule", business_unique_id, path_params, body }).request)
      .toEqual({ method: "POST", businessUniqueId: business_unique_id, path: root + "/environments/preview/schedules/daily/runs", body });
    for (const [operationId, scope] of [
      ["listHostedSchedules", "hosted_app:read"], ["updateHostedSchedule", "hosted_app:deploy"],
      ["createHostedAppFileUpload", "hosted_app:update"], ["copyHostedAppFileToProduction", "hosted_app:deploy"],
      ["createHostedAppArtifactUpload", "hosted_app:deploy"], ["completeHostedAppArtifactUpload", "hosted_app:deploy"]
    ]) {
      expect(V3_ENDPOINTS.find(endpoint => endpoint.operationId === operationId)?.scopes).toEqual([scope]);
    }
  });

  it("keeps Git credentials, private share links and binary ZIP uploads in the CLI", () => {
    for (const operation_id of ["createHostedAppGitCredential", "createHostedPreviewAccess", "uploadHostedAppArtifact"]) {
      expect(V3_ENDPOINTS.some(endpoint => endpoint.operationId === operation_id)).toBe(false);
    }
    for (const suffix of ["git/credentials", "preview-access", "artifacts"]) {
      const path = "/v3/hosted-apps/00000000-0000-4000-8000-000000000001/" + suffix;
      for (const build of [buildExecuteSafeRequest, buildExecuteDestructiveRequest]) {
        expect(() => build({ method: "POST", business_unique_id: "BIZ123", path, body: {} })).toThrow();
      }
    }
  });

  it("links to the password-protected Preview for this project and keeps access details private", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const query = { operation_id: "getHostedPreview", business_unique_id: "BIZ123", path_params: { id } };
    const base = "https://preview-" + id;
    const sample: { url: string | null; draft_newer: boolean } = { url: null, draft_newer: true };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(sample)));
    try {
      const server = createScalevMcpServer(env) as unknown as {
        _registeredTools: Record<string, { handler: (input: typeof query) => Promise<{
          content: { text: string }[]; structuredContent: unknown;
        }> }>
      };
      const read = () => server._registeredTools.get.handler(query);
      expect((await read()).content).toHaveLength(1);
      for (const suffix of [".scalev.app/", "-dev.scalev.app"]) {
        sample.url = base + suffix;
        const result = await read();
        expect(result.structuredContent).toMatchObject({ operation_id: query.operation_id, response: sample });
        expect(result.content[1].text).toContain("[Open Preview](" + sample.url + ")");
        expect(result.content[1].text).toMatch(/password/i);
      }
      for (const url of [base + ".scalev.app/?password=sample", base + ".scalev.app.example", base.replace(/1$/, "2") + ".scalev.app"]) {
        sample.url = url;
        await expect(read()).rejects.toThrow(/^Unexpected Apps Preview URL\.$/);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("returns only secret names, configuration state, and the dashboard link", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const query = { operation_id: "listHostedAppSecrets", business_unique_id: "BIZ123", path_params: { id } };
    const sample = { name: "OPENAI_API_KEY", status: "configured", value: "synthetic-private-value" };
    const fetchMock = vi.fn(async () => Response.json({ data: [sample], extra: "synthetic-private-value" }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const server = createScalevMcpServer({ ...env, SCALEV_API_BASE_URL: "https://api-dev.scalev.com" }) as unknown as {
        _registeredTools: Record<string, { handler: (input: typeof query) => Promise<{ structuredContent?: unknown; isError?: boolean }> }>
      };
      const get = () => server._registeredTools.get.handler(query);
      const result = await get();
      expect(result.structuredContent).toMatchObject({
        response: { data: [{ name: "OPENAI_API_KEY", status: "configured" }], is_paginated: false },
        settings_url: "https://app-dev.scalev.com/ai-builder/" + id + "?tab=settings#secrets"
      });
      expect(JSON.stringify(result)).not.toContain("synthetic-private-value");
      sample.status = "synthetic-private-value";
      await expect(get()).rejects.toThrow(/^Hosted secret settings are unavailable\.$/);
      const writes = searchEndpoints({ scope: "hosted_app:secrets:production:write" }).data;
      expect(writes.map(row => row.operation_id).sort()).toEqual([
        "deleteHostedAppVariable", "setHostedAppProductionVariable", "setHostedAppVariable"
      ]);
      expect(writes.find(row => row.operation_id === "deleteHostedAppVariable"))
        .toMatchObject({ execution_tool: "execute_destructive", is_destructive: true });
      expect(writes.find(row => row.operation_id === "setHostedAppVariable"))
        .toMatchObject({ execution_tool: "execute_safe", is_destructive: false });
      const preview = searchEndpoints({ scope: "hosted_app:secrets:preview:write" }).data;
      expect(preview.map(row => row.operation_id).sort()).toEqual([
        "deleteHostedAppVariable", "setHostedAppPreviewVariable", "setHostedAppVariable"
      ]);
      expect(searchEndpoints({ query: "listHostedAppVariables" }).data)
        .toContainEqual(expect.objectContaining({ operation_id: "listHostedAppVariables", execution_tool: "get" }));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("dispatches every analytics report through get without changing business scope or response envelopes", async () => {
    const response = { buckets: [], totals: { views: 0, visitors: 0, sessions: 0 }, from: "2026-09-01", to: "2026-09-20", timezone: "Asia/Jakarta" };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(response)));
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", fetchMock);
    try {
      const server = createScalevMcpServer(env) as unknown as {
        _registeredTools: Record<string, { handler: (input: Record<string, unknown>) => Promise<{
          structuredContent?: { operation_id?: string; response?: unknown }; isError?: boolean;
        }> }>;
      };
      for (const [operation, path] of webAnalyticsOperations) {
        fetchMock.mockClear();
        const query = operation.startsWith("list")
          ? { ...(path === "entities" ? { entity_type: "landing_page" } : {}), page_size: 10 }
          : { from: "2026-09-01", to: "2026-09-20", timezone: "Asia/Jakarta", page_host: "shop.example", page_path: "", entity_type: "landing_page", entity_id: "123" };
        const result = await server._registeredTools.get.handler({ operation_id: operation, business_unique_id: "BIZ123", query });
        expect(result.isError, operation).not.toBe(true);
        expect(result.structuredContent?.response, operation).toEqual(response);
        expect(result.structuredContent?.operation_id).toBe(operation);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
        expect(url.pathname).toBe(`/v3/web-analytics/${path}`);
        expect(Object.fromEntries(url.searchParams)).toEqual({
          ...Object.fromEntries(Object.entries(query).map(([key, value]) => [key, String(value)])), b_uid: "BIZ123"
        });
        expect(init).toMatchObject({ method: "GET", headers: { authorization: "Bearer test-token" } });
        expect(init.body).toBeUndefined();
      }
    } finally {
      consoleLog.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("forwards customer privacy revisions and country lists and leaves conflicts for the caller to reconcile", async () => {
    const settings = { revision: 3, analytics_consent_countries: ["ID", "AU"], marketing_consent_countries: ["AU"] };
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify(settings)));
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", fetchMock);
    try {
      const server = createScalevMcpServer(env) as unknown as {
        _registeredTools: Record<string, { handler: (input: Record<string, unknown>) => Promise<{
          structuredContent?: { response?: unknown }; isError?: boolean; content?: { text?: string }[];
        }> }>;
      };
      const read = await server._registeredTools.get.handler({
        operation_id: "getCustomerPrivacySettings", business_unique_id: "BIZ123"
      });
      expect(read.structuredContent?.response).toEqual(settings);
      expect(String(fetchMock.mock.calls[0]?.[0])).toBe("https://api.scalev.test/v3/customer-privacy?b_uid=BIZ123");

      fetchMock.mockClear();
      const update = await server._registeredTools.execute_safe.handler({
        operation_id: "updateCustomerPrivacySettings", business_unique_id: "BIZ123", body: settings
      });
      expect(update.isError).not.toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
      expect(String(url)).toBe("https://api.scalev.test/v3/customer-privacy?b_uid=BIZ123");
      expect(init).toMatchObject({ method: "PATCH", body: JSON.stringify(settings) });

      fetchMock.mockClear();
      fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({ error_code: "customer_privacy_conflict" }), { status: 409 }));
      await expect(server._registeredTools.execute_safe.handler({
        operation_id: "updateCustomerPrivacySettings", business_unique_id: "BIZ123", body: settings
      })).rejects.toMatchObject({ status: 409, errorCode: "customer_privacy_conflict" });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      consoleLog.mockRestore();
      consoleError.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("searches business v3 endpoints by keyword, tag, method, and scope", () => {
    const pages = searchEndpoints({ query: "landing page", method: "GET", limit: 5 });
    expect(pages.data.map((endpoint) => endpoint.operation_id)).toContain("listLandingPages");
    expect(pages.data.find((endpoint) => endpoint.operation_id === "listLandingPages")?.execution_tool).toBe("get");

    const orders = searchEndpoints({ tag: "Orders", method: "GET", scope: "order:list", limit: 10 });
    expect(orders.data.some((endpoint) => endpoint.path_template.startsWith("/v3/orders"))).toBe(true);

    const waba = searchEndpoints({ query: "waba account", scope: "waba_account:read", limit: 10 });
    expect(waba.data.some((endpoint) => endpoint.scopes.includes("waba_account:read"))).toBe(true);

    const createPage = searchEndpoints({ query: "create landing page", method: "POST", limit: 10 });
    const createLandingPage = createPage.data.find((endpoint) => endpoint.operation_id === "createLandingPage");
    expect(createLandingPage?.execution_tool).toBe("execute_safe");
    expect(createLandingPage?.is_destructive).toBe(false);
    expect(createLandingPage?.docs_url).toBe("https://dev.scalev.com/docs/landing-pages-api");
    expect(createLandingPage?.docs_topic).toBe("landing_pages_api");
    expect(createLandingPage?.docs_hint).toMatch(/Landing Pages API/);
    for (const operationId of ["createLandingPageDisplay", "validateLandingPageDisplay"]) {
      const endpoint: V3Endpoint | undefined = V3_ENDPOINTS.find((entry) => entry.operationId === operationId);
      expect(endpoint?.requestBody?.properties).toContain("tracking_config_write_version");
    }

    const landingPageOperations = searchEndpoints({ tag: "Landing Pages", limit: 50 }).data.map(
      (endpoint) => endpoint.operation_id
    );
    const phoneChecks = landingPageOperations.filter(id => id === "checkLandingPagePhone");
    expect(landingPageOperations).toHaveLength(14 + phoneChecks.length);
    expect(landingPageOperations).toEqual(
      expect.arrayContaining([
        "listLandingPages",
        "createLandingPage",
        "listLandingPagesSimplified",
        "listLandingPageTags",
        "getLandingPage",
        "updateLandingPage",
        "deleteLandingPage",
        "getLandingPagePublicView",
        "updateLandingPageTags",
        "listLandingPageDisplays",
        "createLandingPageDisplay",
        "getLandingPageDisplay",
        "deleteLandingPageDisplay",
        "validateLandingPageDisplay"
      ])
    );

    const cancelAwb = searchEndpoints({ query: "cancel awb", method: "POST", limit: 10 });
    const cancelOrderAwb = cancelAwb.data.find((endpoint) => endpoint.operation_id === "cancelOrderAwb");
    expect(cancelOrderAwb?.execution_tool).toBe("execute_destructive");
    expect(cancelOrderAwb?.is_destructive).toBe(true);
  });

  it("reads current developer docs by topic or canonical URL", () => {
    const byTopic = getDocs({ topic: "landing_pages_api" });
    expect(byTopic.data).toHaveLength(1);
    expect(byTopic.data[0].url).toBe("https://dev.scalev.com/docs/landing-pages-api");
    expect(byTopic.data[0]).toMatchObject({
      language: "en",
      slug: "landing-pages-api",
      nav_group: "Landing pages",
      nav_path: ["Guide", "Landing pages"],
      source: "../dev-docs/docs/Landing pages/landing-pages-api.md"
    });
    expect(byTopic.data[0].content).toContain("## HTML Mode display payload");
    expect(byTopic.data[0].content).toContain("tracking_config_write_version: 1");
    expect(byTopic.data[0].content).toContain("Do not simply add the capability to an older");
    expect(byTopic.catalog.source).toBe("../dev-docs");
    expect(byTopic.catalog.available_languages).toEqual(["en"]);
    expect(byTopic.catalog.available_nav_groups).toContain("Storefront");
    expect(byTopic.catalog.available_nav_groups_by_language.en).toContain("Landing pages");

    const byUrl = getDocs({ url: "https://dev.scalev.com/docs/landing-pages-api/" });
    const legacy = getDocs({ url: "https://docs.scalev.dev/docs/landing-pages-api/" });
    expect(legacy.data).toEqual(byUrl.data);
    expect(byUrl.data[0].topic).toBe("landing_pages_api");

    const storefront = getDocs({ query: "overview", language: "en", nav_group: "Storefront", limit: 5 });
    expect(storefront.data.map((doc) => doc.topic)).toContain("storefront_api_overview");
    expect(storefront.data.every((doc) => doc.language === "en" && doc.nav_group === "Storefront")).toBe(true);
    expect(getDocs({ topic: "oauth_authorization" }).data[0].slug).toBe("authorization-with-o-auth");
    expect(getDocs({ topic: "dev_introduction" }).data[0].slug).toBe("introduction");
    expect(getDocs({ language: "id" }).data).toEqual([]);

    const webhookGuide = getDocs({ topic: "webhook_events" }).data[0];
    expect(webhookGuide.content).toContain("checkout_intent.abandoned");
    expect(webhookGuide.content).toContain("checkout_intent.completed");
    const recoveryGuide = getDocs({ topic: "checkout_intents" }).data[0];
    expect(recoveryGuide.url).toBe("https://dev.scalev.com/docs/checkout-intents");
    expect(recoveryGuide.content).toContain("https://dev.scalev.com/docs/webhook-events");
  });

  it("exposes only merchant checkout intent operations with their scopes", () => {
    const operations = searchEndpoints({ tag: "Checkout Intents" }).data;
    expect(operations.map((endpoint) => endpoint.operation_id).sort()).toEqual([
      "getCheckoutIntent", "listCheckoutIntents", "sendCheckoutIntentFollowUpEmail"
    ]);
    expect(searchEndpoints({ scope: "checkout_intent:list" }).data[0]).toMatchObject({
      operation_id: "listCheckoutIntents", execution_tool: "get", docs_topic: "checkout_intents"
    });
    expect(searchEndpoints({ scope: "checkout_intent:read" }).data[0].operation_id).toBe("getCheckoutIntent");
    expect(searchEndpoints({ scope: "checkout_intent:follow_up" }).data[0]).toMatchObject({
      operation_id: "sendCheckoutIntentFollowUpEmail", execution_tool: "execute_safe"
    });
    const id = "019c9db5-0fcb-7df3-8c6b-1827b568a61c";
    expect(buildGetRequest({ operation_id: "getCheckoutIntent", path_params: { checkout_intent_id: id }, business_unique_id: "BIZ123" }).request).toMatchObject({
      method: "GET", path: `/v3/checkout-intents/${id}`, businessUniqueId: "BIZ123"
    });
    expect(buildExecuteSafeRequest({ operation_id: "sendCheckoutIntentFollowUpEmail", path_params: { checkout_intent_id: id } }).request).toMatchObject({
      method: "POST", path: `/v3/checkout-intents/${id}/follow-up-email`
    });
    expect(V3_ENDPOINTS.map((endpoint) => endpoint.path)).not.toContain("/v3/checkout-intents/statistics");
    expect(V3_ENDPOINTS.map((endpoint) => endpoint.path)).not.toContain("/v3/checkout-intents/prefill");
    expect(V3_ENDPOINTS.map((endpoint) => endpoint.operationId)).not.toContain("createPageCheckoutIntent");
    expect(V3_ENDPOINTS.map((endpoint) => endpoint.operationId)).not.toContain("createStorefrontCheckoutIntent");
  });

  it.each(["statistics", "prefill", "%73tatistics", "%70refill", "not-a-uuid"])(
    "rejects checkout intent reserved paths and invalid IDs: %s",
    (id) => {
      expect(() => buildGetRequest({ path: `/v3/checkout-intents/${id}` })).toThrow(/checkout_intent_id must be a UUID/);
      expect(() => buildGetRequest({ operation_id: "getCheckoutIntent", path_params: { checkout_intent_id: id } })).toThrow(/checkout_intent_id must be a UUID/);
      expect(() => buildGetRequest({ path: "/v3/checkout-intents/{checkout_intent_id}", path_params: { checkout_intent_id: id } })).toThrow(/checkout_intent_id must be a UUID/);
      expect(() => buildExecuteSafeRequest({ path: `/v3/checkout-intents/${id}/follow-up-email` })).toThrow(/checkout_intent_id must be a UUID/);
      expect(() => buildExecuteSafeRequest({ operation_id: "sendCheckoutIntentFollowUpEmail", path_params: { checkout_intent_id: id } })).toThrow(/checkout_intent_id must be a UUID/);
    }
  );

  it("accepts UUID checkout intent paths without changing other endpoint ID formats", () => {
    const id = "019c9db5-0fcb-7df3-8c6b-1827b568a61c";
    expect(buildGetRequest({ path: `/v3/checkout-intents/${id}?preview=false` }).request.path).toBe(`/v3/checkout-intents/${id}?preview=false`);
    expect(buildExecuteSafeRequest({ path: `/v3/checkout-intents/${id}/follow-up-email` }).request.path).toBe(`/v3/checkout-intents/${id}/follow-up-email`);
    expect(buildGetRequest({ operation_id: "getLandingPage", path_params: { id: 123 } }).request.path).toBe("/v3/pages/123");
  });

  it("exposes merchant subscription operations and routes cancellation through execute_destructive", () => {
    const operations = searchEndpoints({ tag: "Subscriptions" }).data;
    expect(operations.map((endpoint) => endpoint.operation_id).sort()).toEqual([
      "cancelSubscription", "getSubscription", "listSubscriptions", "resumeSubscription"
    ]);

    const byOperation = Object.fromEntries(operations.map((endpoint) => [endpoint.operation_id, endpoint]));
    expect(byOperation.listSubscriptions).toMatchObject({
      execution_tool: "get", scopes: ["order:list"], docs_topic: "subscriptions_overview"
    });
    expect(byOperation.getSubscription).toMatchObject({ execution_tool: "get", scopes: ["order:read"] });
    expect(byOperation.cancelSubscription).toMatchObject({
      execution_tool: "execute_destructive", is_destructive: true, scopes: ["order:update"]
    });
    expect(byOperation.resumeSubscription).toMatchObject({
      execution_tool: "execute_safe", is_destructive: false, scopes: ["order:update"]
    });

    const id = "0199b2f4-6c1e-7a52-9d3b-5e8f1c2a7b40";
    expect(buildGetRequest({ operation_id: "listSubscriptions", query: { status: "active" }, business_unique_id: "BIZ123" }).request).toMatchObject({
      method: "GET", path: "/v3/subscriptions?status=active", businessUniqueId: "BIZ123"
    });
    expect(buildGetRequest({ operation_id: "getSubscription", path_params: { id } }).request).toMatchObject({
      method: "GET", path: `/v3/subscriptions/${id}`
    });
    expect(() =>
      buildExecuteSafeRequest({ operation_id: "cancelSubscription", path_params: { id } })
    ).toThrow(/use execute_destructive/);
    expect(buildExecuteDestructiveRequest({ operation_id: "cancelSubscription", path_params: { id } }).request).toMatchObject({
      method: "POST", path: `/v3/subscriptions/${id}/cancel`
    });
    expect(buildExecuteSafeRequest({ operation_id: "resumeSubscription", path_params: { id } }).request).toMatchObject({
      method: "POST", path: `/v3/subscriptions/${id}/resume`
    });
  });

  it("keeps OAuth flow routes and storefront browser routes out of search", () => {
    const paths = V3_ENDPOINTS.map((endpoint) => endpoint.path);

    expect(paths).not.toContain("/v3/me");
    expect(paths).not.toContain("/v3/oauth/authorize");
    expect(paths).not.toContain("/v3/oauth/token");
    expect(paths).not.toContain("/v3/oauth/register");
    expect(paths).not.toContain("/v3/oauth/scopes");
    expect(paths).not.toContain("/v3/oauth/applications/me");
    expect(paths).not.toContain("/v3/me/connected_businesses");
    expect(paths).not.toContain("/v3/business-users/me/accept-invitation");
    expect(paths).not.toContain("/v3/business-users/me/deny-invitation");
    expect(paths).not.toContain("/v3/stores/{store_id}/public/items");
    expect(paths).not.toContain("/v3/stores/{store_id}/customers/me");
    for (const path of ["/v3/web-analytics/self-traffic", "/v3/public/e", "/v3/public/privacy/choice", "/v3/public/self-traffic"]) {
      expect(paths).not.toContain(path);
      expect(() => buildGetRequest({ path })).toThrow(/No get-compatible/);
      expect(() => buildExecuteSafeRequest({ path })).toThrow(/No execute_safe-compatible/);
    }
  });

  it("keeps direct payment routes out of search", () => {
    const paths = V3_ENDPOINTS.map((endpoint) => endpoint.path);

    expect(paths).not.toContain("/v3/orders/{id}/check-payment");
    expect(paths).not.toContain("/v3/orders/{id}/check-settlement");
    expect(paths).not.toContain("/v3/orders/{id}/payment");
    expect(paths).not.toContain("/v3/orders/pg-reference-id/{pg_reference_id}");
    expect(paths).not.toContain("/v3/orders/pg-reference-ids");
    expect(paths).not.toContain("/v3/stores/{store_id}/payment-accounts");
    expect(paths).not.toContain("/v3/stores/{store_id}/payment-methods");
  });

  it("retains and forwards business store and variant reference constraints", () => {
    const productList = V3_ENDPOINTS.find((endpoint) => endpoint.operationId === "listProducts");
    const storeProducts = V3_ENDPOINTS.find(
      (endpoint) => endpoint.operationId === "listBusinessStoreProducts"
    );
    const variant = V3_ENDPOINTS.find((endpoint) => endpoint.operationId === "getVariant");

    expect(productList?.queryParams.find((parameter) => parameter.name === "store_id")?.schema).toMatchObject({
      type: "string",
      minLength: 1,
      pattern: expect.stringContaining("store_")
    });
    expect(storeProducts?.pathParams.find((parameter) => parameter.name === "store_id")?.schema).toMatchObject({
      type: "string",
      minLength: 1,
      pattern: expect.stringContaining("store_")
    });
    expect(variant?.pathParams.find((parameter) => parameter.name === "id")?.schema).toMatchObject({
      type: "string",
      minLength: 1,
      pattern: expect.stringContaining("variant_")
    });

    expect(
      buildGetRequest({ operation_id: "listProducts", query: { store_id: "12,store_abc" } }).request.path
    ).toBe("/v3/products?store_id=12%2Cstore_abc");
    expect(
      buildGetRequest({
        operation_id: "listBusinessStoreProducts",
        path_params: { store_id: "store_abc" }
      }).request.path
    ).toBe("/v3/stores/store_abc/products");

    for (const id of [12, "variant_abc", "018f47a8-b43c-7bf2-9a6d-6e584105bca6"]) {
      expect(buildGetRequest({ operation_id: "getVariant", path_params: { id } }).request.path).toBe(
        `/v3/variants/${id}`
      );
    }
  });

  it("builds get requests from operation_id", () => {
    const { endpoint, request } = buildGetRequest({
      operation_id: "getLandingPage",
      path_params: { id: 123 },
      query: { include: ["current_page_display", "store"], preview: true }
    });

    expect(endpoint.operationId).toBe("getLandingPage");
    expect(request).toEqual({
      method: "GET",
      path: "/v3/pages/123?include=current_page_display&include=store&preview=true"
    });
  });

  it("builds get requests from catalog-matching concrete paths", () => {
    const { endpoint, request } = buildGetRequest({
      path: "/v3/pages/123?page_size=10",
      business_unique_id: "BIZ123",
      query: { page_size: 20 }
    });

    expect(endpoint.operationId).toBe("getLandingPage");
    expect(request.path).toBe("/v3/pages/123?page_size=20");
    expect(request.businessUniqueId).toBe("BIZ123");
  });

  it("recovers misplaced business selectors for get requests", () => {
    expect(
      buildGetRequest({
        operation_id: "listLandingPages",
        query: { business_unique_id: "BIZ123", page_size: 10 }
      }).request
    ).toEqual({
      method: "GET",
      path: "/v3/pages?page_size=10",
      businessUniqueId: "BIZ123"
    });

    expect(
      buildGetRequest({
        path: "/v3/pages?business_unique_id=BIZ123&page_size=20"
      }).request
    ).toEqual({
      method: "GET",
      path: "/v3/pages?page_size=20",
      businessUniqueId: "BIZ123"
    });

    expect(
      buildGetRequest({
        operation_id: "listLandingPages",
        query_params: { business_unique_id: "BIZ123", page_size: 30 },
        header_params: { business_unique_id: "BIZ123" }
      }).request
    ).toEqual({
      method: "GET",
      path: "/v3/pages?page_size=30",
      businessUniqueId: "BIZ123"
    });
  });

  it("validates required query parameters from the catalog", () => {
    expect(() =>
      buildGetRequest({
        operation_id: "searchBusinessStoreProductKnowledge",
        path_params: { store_id: "store_123" }
      })
    ).toThrow(
      /Missing required query parameter.*search/
    );

    const { request } = buildGetRequest({
      operation_id: "searchBusinessStoreProductKnowledge",
      path_params: { store_id: "store_123" },
      query: { search: "bundle" }
    });

    expect(request.path).toBe("/v3/stores/store_123/product-knowledge?search=bundle");
  });

  it("builds execute requests for non-GET operations", () => {
    const { endpoint, request } = buildExecuteSafeRequest({
      operation_id: "createLandingPage",
      body: { name: "Launch", slug: "launch", page_display: { type: "html_mode" } }
    });

    expect(endpoint.operationId).toBe("createLandingPage");
    expect(request).toEqual({
      method: "POST",
      path: "/v3/pages",
      body: { name: "Launch", slug: "launch", page_display: { type: "html_mode" } }
    });
  });

  it("keeps safe and destructive execute builders separated", () => {
    expect(() =>
      buildExecuteSafeRequest({
        operation_id: "deleteLandingPage",
        path_params: { id: 123 }
      })
    ).toThrow(/use execute_destructive/);

    expect(() =>
      buildExecuteDestructiveRequest({
        operation_id: "createLandingPage",
        body: { name: "Launch", slug: "launch" }
      })
    ).toThrow(/use execute_safe/);

    const { endpoint, request } = buildExecuteDestructiveRequest({
      operation_id: "deleteLandingPage",
      path_params: { id: 123 }
    });

    expect(endpoint.operationId).toBe("deleteLandingPage");
    expect(request).toEqual({
      method: "DELETE",
      path: "/v3/pages/123",
      body: undefined
    });
  });

  it("builds every semantic landing-page and order operation request", () => {
    expect(
      buildGetRequest({
        operation_id: "listLandingPages",
        business_unique_id: "BIZ123",
        query: { page_size: 10 }
      }).request
    ).toEqual({ method: "GET", path: "/v3/pages?page_size=10", businessUniqueId: "BIZ123" });

    expect(buildGetRequest({ operation_id: "getLandingPage", path_params: { id: 123 } }).request).toMatchObject({
      method: "GET",
      path: "/v3/pages/123"
    });

    expect(buildExecuteSafeRequest({ operation_id: "createLandingPage", body: { name: "Launch" } }).request).toEqual({
      method: "POST",
      path: "/v3/pages",
      body: { name: "Launch" }
    });

    expect(
      buildExecuteSafeRequest({ operation_id: "updateLandingPage", path_params: { id: 123 }, body: { name: "New" } })
        .request
    ).toEqual({ method: "PATCH", path: "/v3/pages/123", body: { name: "New" } });

    expect(buildExecuteDestructiveRequest({ operation_id: "deleteLandingPage", path_params: { id: 123 } }).request)
      .toMatchObject({ method: "DELETE", path: "/v3/pages/123" });

    expect(buildGetRequest({ operation_id: "listLandingPagesSimplified", query: { page_size: 5 } }).request).toEqual({
      method: "GET",
      path: "/v3/pages/simplified?page_size=5"
    });

    expect(buildGetRequest({ operation_id: "listLandingPageTags" }).request).toEqual({
      method: "GET",
      path: "/v3/pages/tags"
    });

    expect(buildGetRequest({ operation_id: "getLandingPagePublicView", path_params: { id: 123 } }).request).toEqual({
      method: "GET",
      path: "/v3/pages/123/public"
    });

    expect(
      buildExecuteSafeRequest({ operation_id: "updateLandingPageTags", path_params: { id: 123 }, body: { tags: ["Review"] } })
        .request
    ).toEqual({ method: "POST", path: "/v3/pages/123/update-tags", body: { tags: ["Review"] } });

    expect(
      buildGetRequest({ operation_id: "listLandingPageDisplays", path_params: { page_id: 123 }, query: { page_size: 5 } })
        .request
    ).toEqual({ method: "GET", path: "/v3/pages/123/page-displays?page_size=5" });

    expect(
      buildExecuteSafeRequest({
        operation_id: "createLandingPageDisplay",
        path_params: { page_id: 123 },
        body: { render_mode: "html_mode" }
      }).request
    ).toEqual({
      method: "POST",
      path: "/v3/pages/123/page-displays",
      body: { render_mode: "html_mode" }
    });

    expect(
      buildExecuteSafeRequest({
        operation_id: "validateLandingPageDisplay",
        path_params: { page_id: 123 },
        body: { render_mode: "html_mode" }
      }).request
    ).toEqual({
      method: "POST",
      path: "/v3/pages/123/page-displays/validate",
      body: { render_mode: "html_mode" }
    });

    expect(
      buildGetRequest({ operation_id: "getLandingPageDisplay", path_params: { page_id: 123, display_id: 987 } }).request
    ).toEqual({
      method: "GET",
      path: "/v3/pages/123/page-displays/987"
    });

    expect(
      buildExecuteDestructiveRequest({
        operation_id: "deleteLandingPageDisplay",
        path_params: { page_id: 123, display_id: 987 }
      }).request
    ).toMatchObject({ method: "DELETE", path: "/v3/pages/123/page-displays/987" });

    expect(buildGetRequest({ operation_id: "listOrders", query: { status: "pending" } }).request).toEqual({
      method: "GET",
      path: "/v3/orders?status=pending"
    });

    expect(buildGetRequest({ operation_id: "getOrder", path_params: { id: 456 } }).request).toMatchObject({
      method: "GET",
      path: "/v3/orders/456"
    });

    expect(buildExecuteSafeRequest({ operation_id: "createOrder", body: { customer_name: "Reviewer" } }).request)
      .toMatchObject({ method: "POST", path: "/v3/orders", body: { customer_name: "Reviewer" } });

    expect(
      buildExecuteSafeRequest({ operation_id: "updateOrder", path_params: { id: 456 }, body: { notes: "Reviewed" } })
        .request
    ).toMatchObject({ method: "PATCH", path: "/v3/orders/456", body: { notes: "Reviewed" } });

    expect(buildExecuteSafeRequest({ operation_id: "changeOrderStatus", body: { ids: [456], status: "confirmed" } }).request)
      .toMatchObject({ method: "POST", path: "/v3/orders/change-status" });

    expect(buildExecuteDestructiveRequest({ operation_id: "cancelOrderAwb", body: { ids: [456] } }).request)
      .toMatchObject({ method: "POST", path: "/v3/orders/cancel-awb" });
  });

  it("runs every registered semantic tool through the intended Scalev API request", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "content-type": "application/json" }
      });
    });
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => undefined);

    vi.stubGlobal("fetch", fetchMock);

    try {
      const server = createScalevMcpServer(env);
      const registeredTools = (
        server as unknown as {
          _registeredTools: Record<
            string,
            {
              handler: (input: Record<string, unknown>) => Promise<unknown>;
            }
          >;
        }
      )._registeredTools;

      const cases = [
        {
          tool: "list_landing_pages",
          input: { business_unique_id: "BIZ123", page_size: 10, query: { status: "draft" } },
          method: "GET",
          url: "https://api.scalev.test/v3/pages?status=draft&page_size=10&b_uid=BIZ123"
        },
        {
          tool: "list_landing_page_tags",
          input: { business_unique_id: "BIZ123" },
          method: "GET",
          url: "https://api.scalev.test/v3/pages/tags?b_uid=BIZ123"
        },
        {
          tool: "get_landing_page",
          input: { business_unique_id: "BIZ123", id: 123, include: "current_page_display", preview: true },
          method: "GET",
          url: "https://api.scalev.test/v3/pages/123?include=current_page_display&preview=true&b_uid=BIZ123"
        },
        {
          tool: "get_landing_page_public_view",
          input: { business_unique_id: "BIZ123", id: 123 },
          method: "GET",
          url: "https://api.scalev.test/v3/pages/123/public?b_uid=BIZ123"
        },
        {
          tool: "create_landing_page",
          input: { business_unique_id: "BIZ123", body: { name: "Review", is_published: true } },
          method: "POST",
          url: "https://api.scalev.test/v3/pages?b_uid=BIZ123",
          body: { name: "Review", is_published: true }
        },
        {
          tool: "update_landing_page",
          input: { business_unique_id: "BIZ123", id: 123, body: { is_published: false } },
          method: "PATCH",
          url: "https://api.scalev.test/v3/pages/123?b_uid=BIZ123",
          body: { is_published: false }
        },
        {
          tool: "update_landing_page_tags",
          input: { business_unique_id: "BIZ123", id: 123, tags: ["Review", "Promo"] },
          method: "POST",
          url: "https://api.scalev.test/v3/pages/123/update-tags?b_uid=BIZ123",
          body: { tags: ["Review", "Promo"] }
        },
        {
          tool: "delete_landing_page",
          input: { business_unique_id: "BIZ123", id: 123 },
          method: "DELETE",
          url: "https://api.scalev.test/v3/pages/123?b_uid=BIZ123"
        },
        {
          tool: "list_landing_page_displays",
          input: { business_unique_id: "BIZ123", page_id: 123, page_size: 10 },
          method: "GET",
          url: "https://api.scalev.test/v3/pages/123/page-displays?page_size=10&b_uid=BIZ123"
        },
        {
          tool: "create_landing_page_display",
          input: { business_unique_id: "BIZ123", page_id: 123, body: { render_mode: "html_mode" } },
          method: "POST",
          url: "https://api.scalev.test/v3/pages/123/page-displays?b_uid=BIZ123",
          body: { render_mode: "html_mode" }
        },
        {
          tool: "validate_landing_page_display",
          input: { business_unique_id: "BIZ123", page_id: 123, body: { render_mode: "html_mode" } },
          method: "POST",
          url: "https://api.scalev.test/v3/pages/123/page-displays/validate?b_uid=BIZ123",
          body: { render_mode: "html_mode" }
        },
        {
          tool: "get_landing_page_display",
          input: { business_unique_id: "BIZ123", page_id: 123, display_id: 987 },
          method: "GET",
          url: "https://api.scalev.test/v3/pages/123/page-displays/987?b_uid=BIZ123"
        },
        {
          tool: "delete_landing_page_display",
          input: { business_unique_id: "BIZ123", page_id: 123, display_id: 987 },
          method: "DELETE",
          url: "https://api.scalev.test/v3/pages/123/page-displays/987?b_uid=BIZ123"
        },
        {
          tool: "list_orders",
          input: { business_unique_id: "BIZ123", page_size: 10, status: "pending", payment_status: "paid" },
          method: "GET",
          url: "https://api.scalev.test/v3/orders?page_size=10&status=pending&payment_status=paid&b_uid=BIZ123"
        },
        {
          tool: "get_order",
          input: { business_unique_id: "BIZ123", id: 456 },
          method: "GET",
          url: "https://api.scalev.test/v3/orders/456?b_uid=BIZ123"
        },
        {
          tool: "create_order",
          input: { business_unique_id: "BIZ123", body: { customer_name: "Reviewer" } },
          method: "POST",
          url: "https://api.scalev.test/v3/orders?b_uid=BIZ123",
          body: { customer_name: "Reviewer" }
        },
        {
          tool: "update_order",
          input: { business_unique_id: "BIZ123", id: 456, body: { notes: "Reviewed" } },
          method: "PATCH",
          url: "https://api.scalev.test/v3/orders/456?b_uid=BIZ123",
          body: { notes: "Reviewed" }
        },
        {
          tool: "change_order_status",
          input: { business_unique_id: "BIZ123", body: { ids: [456], status: "confirmed" } },
          method: "POST",
          url: "https://api.scalev.test/v3/orders/change-status?b_uid=BIZ123",
          body: { ids: [456], status: "confirmed" }
        },
        {
          tool: "get_order_statistics",
          input: { business_unique_id: "BIZ123", breakdown_date: "day", is_breakdown_status: true },
          method: "GET",
          url: "https://api.scalev.test/v3/orders/statistics?breakdown_date=day&is_breakdown_status=true&b_uid=BIZ123",
          body: null
        }
      ];

      for (const testCase of cases) {
        fetchMock.mockClear();

        const result = (await registeredTools[testCase.tool].handler(testCase.input)) as {
          structuredContent?: {
            operation_id?: string;
            method?: string;
            response?: unknown;
          };
        };
        const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
        const headers = requestInit?.headers as Record<string, string> | undefined;

        expect(fetchMock, testCase.tool).toHaveBeenCalledTimes(1);
        expect(String(fetchMock.mock.calls[0]?.[0]), testCase.tool).toBe(testCase.url);
        expect(requestInit?.method, testCase.tool).toBe(testCase.method);
        expect(headers?.authorization, testCase.tool).toBe("Bearer test-token");

        if (testCase.body) {
          expect(headers?.["content-type"], testCase.tool).toBe("application/json");
          expect(requestInit?.body, testCase.tool).toBe(JSON.stringify(testCase.body));
        } else {
          expect(headers?.["content-type"], testCase.tool).toBeUndefined();
          expect(requestInit?.body, testCase.tool).toBeUndefined();
        }

        expect(result.structuredContent?.method, testCase.tool).toBe(testCase.method);
        expect(result.structuredContent?.response, testCase.tool).toEqual({ ok: true });
      }
    } finally {
      consoleLog.mockRestore();
    }
  });

  it("treats extra execute fields as the request body when body is omitted", () => {
    expect(
      normalizeExecuteInput({
        operation_id: "createBundle",
        business_unique_id: "BIZ123",
        name: "MCP Test Bundle",
        public_name: "MCP Test Bundle"
      })
    ).toEqual({
      operation_id: "createBundle",
      path: undefined,
      business_unique_id: "BIZ123",
      path_params: undefined,
      query: undefined,
      body: { name: "MCP Test Bundle", public_name: "MCP Test Bundle" }
    });
  });

  it("parses JSON-string execute bodies when clients serialize the body field", () => {
    expect(
      normalizeExecuteInput({
        operation_id: "createBundle",
        body: "{\"name\":\"MCP Test Bundle\",\"public_name\":\"MCP Test Bundle\"}"
      })
    ).toEqual({
      operation_id: "createBundle",
      body: { name: "MCP Test Bundle", public_name: "MCP Test Bundle" }
    });
  });

  it("recovers misplaced business selectors for execute requests", () => {
    expect(
      normalizeExecuteInput({
        operation_id: "createLandingPage",
        body: { business_unique_id: "BIZ123", name: "Launch", slug: "launch" }
      })
    ).toEqual({
      operation_id: "createLandingPage",
      path: undefined,
      business_unique_id: "BIZ123",
      path_params: undefined,
      query: undefined,
      body: { name: "Launch", slug: "launch" }
    });

    expect(
      normalizeExecuteInput({
        operation_id: "createLandingPage",
        body: "{\"business_unique_id\":\"BIZ123\",\"name\":\"Launch\"}"
      })
    ).toEqual({
      operation_id: "createLandingPage",
      path: undefined,
      business_unique_id: "BIZ123",
      path_params: undefined,
      query: undefined,
      body: { name: "Launch" }
    });

    expect(
      normalizeExecuteInput({
        operation_id: "createBundle",
        query_params: { business_unique_id: "BIZ123" },
        header_params: { business_unique_id: "BIZ123" },
        name: "MCP Test Bundle"
      })
    ).toEqual({
      operation_id: "createBundle",
      path: undefined,
      business_unique_id: "BIZ123",
      path_params: undefined,
      query: undefined,
      body: { name: "MCP Test Bundle" }
    });
  });

  it("rejects conflicting business selectors instead of guessing", () => {
    expect(() =>
      normalizeBusinessSelectorInput({
        operation_id: "listLandingPages",
        business_unique_id: "BIZ123",
        query: { business_unique_id: "BIZ456" }
      })
    ).toThrow(/Conflicting business_unique_id values/);
  });

  it("rejects unknown, malformed, or unsafe catalog requests", () => {
    expect(() => buildExecuteSafeRequest({ operation_id: "missingOperation" })).toThrow(/Unknown v3 operation_id/);

    expect(() => buildGetRequest({ operation_id: "getLandingPage" })).toThrow(/Missing required path parameter/);

    expect(() => buildGetRequest({ operation_id: "createLandingPage" })).toThrow(/get cannot run POST/);

    expect(() => buildExecuteSafeRequest({ operation_id: "getLandingPage", path_params: { id: 123 } })).toThrow(
      /execute_safe cannot run GET/
    );

    expect(() =>
      buildGetRequest({
        operation_id: "getLandingPage",
        path_params: { id: 123 },
        body: { not: "allowed" }
      })
    ).toThrow(/get does not accept a request body/);

    expect(() =>
      buildGetRequest({
        path: "/v3/oauth/authorize"
      })
    ).toThrow(/No get-compatible business-authenticated v3 catalog operation/);

    expect(() =>
      buildGetRequest({
        path: "/v3/stores/store_123/public/items"
      })
    ).toThrow(/No get-compatible business-authenticated v3 catalog operation/);

    expect(() => buildExecuteSafeRequest({ path: "/v3/pages/123" })).toThrow(/Ambiguous execute_safe path/);
  });
});
