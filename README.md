# Scalev Claude Connector

Indonesian version: [README.id.md](README.id.md)

Remote MCP server for the Scalev API v3, hosted at:

```text
https://mcp.scalev.com/mcp
```

The Worker is a thin MCP wrapper. It does not inspect token claims, store selected-business state, or authorize business actions locally. It forwards the merchant's OAuth bearer token to the Scalev API `/v3`; the Scalev API owns token validation, business selection, scope checks, audit logs, rate limits, and endpoint behavior.

## Install In Claude

1. Open Claude settings.
2. Go to Connectors.
3. Add a custom connector with `https://mcp.scalev.com/mcp`.
4. Complete the Scalev OAuth consent flow.
5. In chat, enable the Scalev connector from the tools/connectors menu.

OAuth uses Dynamic Client Registration as the primary path. Scalev also advertises Client ID Metadata Document support for compatible MCP clients. Tokens must be bound to the MCP resource:

```text
https://mcp.scalev.com/mcp
```

## Local Development

```bash
pnpm install
pnpm dev
```

Required local variables can be placed in `.dev.vars`:

```bash
SCALEV_API_BASE_URL=https://api.scalev.test
SCALEV_OAUTH_ISSUER=https://api.scalev.test/v3/oauth
MCP_RESOURCE_URI=https://mcp.scalev.test/mcp
ALLOWED_ORIGINS=http://localhost:6274,https://claude.ai,https://claude.com,https://chatgpt.com,https://chat.openai.com,https://platform.openai.com
```

Browser-origin validation allows known Claude, ChatGPT, and OpenAI origins by
default. Requests without an `Origin` header are allowed for server-to-server
MCP clients.

Optional Sentry:

```bash
SENTRY_DSN=...
SENTRY_ENVIRONMENT=development
```

`SENTRY_DSN` is public routing configuration, not a bearer credential. Keep
Sentry auth tokens out of Worker vars.

No bearer tokens, request bodies, customer records, order payloads, or landing page payloads are logged.
Production responses include HSTS, `x-content-type-options: nosniff`, and `x-frame-options: DENY`.
The security contact file is published at `https://mcp.scalev.com/.well-known/security.txt`.
The public health check for uptime/status monitoring is `https://mcp.scalev.com/health`.

## Data Flow

```text
Claude -> mcp.scalev.com/mcp -> api.scalev.com/v3 -> Scalev business data
```

- Claude discovers protected-resource metadata at `/.well-known/oauth-protected-resource/mcp`.
- The Scalev API publishes OAuth authorization-server metadata at `/v3/oauth/.well-known/oauth-authorization-server`.
- Claude obtains a merchant OAuth token from the Scalev API.
- The Worker receives the token and forwards it unchanged to the Scalev API `/v3`.
- For business-scoped tools, `business_unique_id` is forwarded to the Scalev API as `b_uid`.

Call `get_me` first. It returns active connected businesses only. If `connected_businesses` has more than one entry, choose one `connected_businesses[].unique_id` and pass it as top-level `business_unique_id` to business tools.

## Tools

| Tool | Type | Description |
| --- | --- | --- |
| `get_me` | Read | Returns token-level identity and connected businesses. |
| `get_docs` | Local read | Reads bundled Scalev developer docs without calling the Scalev API or changing business data. |
| `list_skills` | Local read | Discover official skills by name or keyword. |
| `get_skill` | Local read | Read one workflow and list its available references and assets. |
| `get_skill_resource` | Local read | Load one resource by its exact relative path. |
| `search` | Local read | Searches the generated business-authenticated `/v3` catalog. |
| `get` | Read | Runs one catalog-approved GET operation. |
| `execute_safe` | Non-destructive write | Runs one non-destructive non-GET catalog operation. |
| `execute_destructive` | Destructive write | Runs one destructive catalog operation such as delete, cancel, revoke, remove, or disconnect. |
| `list_landing_pages` | Read | Lists business landing pages. |
| `list_landing_page_tags` | Read | Lists landing page tags visible to the business. |
| `get_landing_page` | Read | Gets one business landing page. |
| `get_landing_page_public_view` | Read | Gets authenticated public rendering data for one landing page. |
| `create_landing_page` | Non-destructive write | Creates a landing page. For HTML Mode publish-in-one-call, include `is_published: true` with `page_display`. |
| `update_landing_page` | Non-destructive write | Updates landing page metadata or publishing state. |
| `update_landing_page_tags` | Non-destructive write | Replaces tags assigned to a landing page. |
| `delete_landing_page` | Destructive write | Soft-deletes a landing page. |
| `list_landing_page_displays` | Read | Lists saved display versions for a landing page. |
| `create_landing_page_display` | Non-destructive write | Creates a new display version with HTML/CSS/JS, pixels, or checkout form data. |
| `validate_landing_page_display` | Non-destructive write | Validates a display payload without saving it. |
| `get_landing_page_display` | Read | Gets one saved landing page display. |
| `delete_landing_page_display` | Destructive write | Deletes one saved landing page display. |
| `list_orders` | Read | Lists business orders with filters and cursor pagination. |
| `get_order` | Read | Gets one business order. |
| `create_order` | Non-destructive write | Creates a business order. |
| `update_order` | Non-destructive write | Updates one business order. |
| `change_order_status` | Non-destructive write | Changes order status or payment status after explicit user intent. |
| `get_order_statistics` | Read | Returns aggregated order statistics for the business (totals, revenue, optional time and dimensional breakdowns). |

`search` returns `execution_tool` as `get`, `execute_safe`, or `execute_destructive`. Use that value. The Worker rejects safe/destructive mismatches.
OAuth flow, storefront browser, OAuth billing, developer payout, and direct payment-gateway endpoints are intentionally excluded from the generated MCP catalog.
Dashboard self-traffic exclusions and public browser event/consent collection are also excluded.

Older clients may still remember a single `execute` tool from an early connector build. Refresh the connector tool list and use `execute_safe` or `execute_destructive` according to the `search.execution_tool` value.

## Scalev Apps

Use `get_skill` with `name: "scalev-apps"`, then load `references/cli.md` with `get_skill_resource`. Run `scalev auth login` for a general CLI session. In the project folder, `scalev apps setup` lets you choose a business and select or create a project.

Use `search` to check scopes and select the connected business. Use `get` with the project ID in `path_params.id`.

| Goal | Operation |
| --- | --- |
| Open the password-protected Preview | `getHostedPreview`. Enter the password in the browser. The owner manages sharing in the dashboard. |
| Inspect a deployment and its diagnostics | `getHostedDeployment` and `getHostedDeploymentDiagnostics` with `deployment_id` |
| Check the active Git source | `getHostedAppGitSource`. Use `scalev apps git clone` for local Git access. |
| Inspect scheduled work | `listHostedSchedules` and `listHostedScheduleRuns` for the selected environment |

Use `get_docs` with `build_a_crud_app`, `deploy_a_hosted_app`, `store_app_files` or `schedule_background_jobs` for implementation details. The CLI handles Git credentials and local artifact uploads. For a file, `scalev apps files upload ./cover.png --json` saves it in Preview. The API uses `createHostedAppFileUpload` to authorize the transfer. Copying a file to Production with `copyHostedAppFileToProduction` and publishing a release are separate actions. Ask the owner to confirm each Production change.

## Official skills

Call `list_skills` with an optional `query` such as `checkout`. You can also use the `recommended_skill` name on a matching `search` result. Pass `name` to `get_skill`, then pass its `name`, `version` and one listed `path` to `get_skill_resource`. For example, load `references/checkout.md` from `scalev-pages`. If the version changed, reload the instructions before using another reference.

The landing page and checkout workflow supports HTML Mode only. Builder mode is deprecated. These tools read bundled public files without making network requests or accessing a business's private skill library. Business actions still require the merchant's authorization.

## Scopes In Plain English

Scalev OAuth consent groups scopes by the business data or action they unlock:

- `page:list` and `page:read`: view landing pages.
- `page:create`, `page:update`, and `page:delete`: create, edit, publish, unpublish, or delete landing pages.
- `order:list` and `order:read`: view orders.
- `order:create` and `order:update`: create or edit orders.
- `order:change_status`: change order or payment status.
- `order:statistics:read`: view aggregated order statistics (totals, revenue, breakdowns).
- `web_analytics:read`: view Web Analytics reports and find reporting entities, stores, and payment links.
- `business:read` and `business:update`: read or update country-based customer privacy settings.

The connector never grants more access than the merchant approved in Scalev. The Scalev API enforces scopes per selected business on every call.

## Web Analytics

Use the existing `search`, `get_docs`, and `get` tools for all 15 Web Analytics operations. The catalog includes entity/store/payment-link selectors and traffic, pages, sources, audience, conversion, journeys, entity funnels, source revenue, ad clicks, order funnels, and engagement reports. These use `web_analytics:read`; they do not need order read or payment-action scopes.

Discover operations with `search({"scope":"web_analytics:read","limit":50})`, then read the returned `docs_topic` with `get_docs`. A traffic call looks like:

```json
{
  "operation_id": "getWebAnalyticsTraffic",
  "business_unique_id": "BIZ123",
  "query": {
    "from": "2026-09-01",
    "to": "2026-09-20",
    "timezone": "Asia/Jakarta",
    "entity_type": "landing_page",
    "entity_id": "123"
  }
}
```

Reports require `from` and `to` dates. Use the endpoint's search metadata and guide for supported filters, retention limits, metrics, and attribution rules. Report responses are forwarded unchanged: do not sum daily visitor/session counts to invent range totals, or compare cohort outcomes with paid-date conversion counts as if they had the same date rules. Entity, store, and payment-link selectors use cursor pagination; pass the returned cursor unchanged with the same business, entity type, and search query.

Customer privacy settings use `getCustomerPrivacySettings` through `get` (`business:read`) and `updateCustomerPrivacySettings` through `execute_safe` (`business:update`). Read the `customer_privacy_settings` guide and current settings first. An authorized update must send the current `revision` plus both complete `analytics_consent_countries` and `marketing_consent_countries` lists. On a revision conflict, reload and reconcile the requested changes before retrying. This changes the business's country requirements; it does not submit a visitor's consent or create analytics events.

## Reviewer Prompts

Use a populated review business with at least 30 orders, 5 landing pages, 5 customers, and 10 products.

1. "Use Scalev to list my connected businesses, choose the review business, and summarize my landing pages."
2. "Create a draft HTML Mode landing page called Claude Review Draft, update it to publish with `is_published: true`, fetch it, then delete it."
3. "On the ICA Testing Account business, find pending orders, fetch one order, update its notes, change its status to confirmed, then show me my order statistics broken down by day."

Negative checks:

- Ask Claude to run a destructive operation with `execute_safe`; it should refuse or receive a wrong-tool error.
- Omit `business_unique_id` when multiple businesses are connected; the Scalev API should return a friendly selector-required error.
- Revoke the OAuth grant in Scalev, reconnect, and repeat the identity and list flow.

Submission package drafts live in `submission/claude-connector-submission.md`,
`submission/compliance-memo.md`, `submission/operational-runbook.md`, and
`submission/pre-feedback-email.md`.

## Public naming

Use **Scalev API** in documentation, examples, MCP tool descriptions, generated catalogs, source identifiers and configuration. Keep internal service names out of this repository.

## Catalog Sync

The endpoint catalog is generated from the sibling OpenAPI repo:

```bash
pnpm generate:v3-catalog
pnpm check:v3-catalog
pnpm generate:catalog-surface-report
pnpm check:catalog-surface-report
```

The docs catalog is generated from English public guides and `_order.yaml` navigation in the sibling `../dev-docs` repo (`v3` branch). Guide URLs use `https://dev.scalev.com/docs/<slug>`:

```bash
pnpm generate:docs-catalog
pnpm check:docs-catalog
```

When Scalev API business-authenticated `/v3` behavior changes, update the Scalev API backend, `../api-openapi/specs/v3/openapi.yaml`, and the generated catalog in the same work.

The skills catalog comes from `../skills/skills/` in the public `scalevcom/skills` mirror. Run `pnpm generate:skills-catalog` and `pnpm check:skills-catalog`. For paired work, point `SCALEV_SKILLS_DIR` at the source directory containing the individual skill folders. The hourly catalog sync calls Deploy when skill content changes. Every deployment regenerates and tests the bundled catalog before publishing the Worker.

## Deployment

Deployments run from GitHub Actions on pushes to `main`, or manually through the `Deploy` workflow.

Required GitHub Actions secret:

- `OP_SERVICE_ACCOUNT_TOKEN`

The deploy workflow loads the Cloudflare credentials at runtime from the
`spa-deployer` item in the `scalev` 1Password vault.

Required API token permission:

- `Account: Workers Scripts: Edit`

The `mcp.scalev.com` custom domain is managed in Cloudflare dashboard. CI intentionally does not manage Worker routes.

Before merging:

```bash
pnpm check:submission-local
```

This local preflight runs the generated catalog checks, asset integrity check,
catalog risk scan, catalog surface report check, logging privacy guard,
evidence redaction and reviewer-evidence structure checks, submission
text/package/workspace checks, TypeScript typecheck, Vitest suite, and Wrangler
dry-run.

The workspace check discovers the Scalev API checkout among sibling directories. If multiple checkouts exist or the backend lives elsewhere, set `SCALEV_API_REPO` to its path (relative to this repository or absolute):

```bash
SCALEV_API_REPO=../scalev-api pnpm check:submission-local
```

After production deploy, run the live readiness check:

```bash
pnpm check:live-readiness
```

Immediately before submission, run the final gate:

```bash
pnpm check:submission-final
```

This reruns the local package checks, fails on unresolved reviewer placeholders
or pending evidence, requires reviewer-evidence final mode to pass, and then
requires the live readiness checks to pass.

While deployment work is still pending, use the report-only form to capture
current live gaps without failing the shell:

```bash
pnpm check:live-readiness:report
```

## Legal And Support

- Privacy Policy: https://scalev.com/privacy
- Terms: https://scalev.com/terms
- Support: https://scalev.com/contact-us
- Security Contact: https://mcp.scalev.com/.well-known/security.txt
- Security Commitments: https://scalev.com/security
- Source Code: https://github.com/scalevcom/scalev-mcp
