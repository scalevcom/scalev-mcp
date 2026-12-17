# Catalog Surface Report

Generated from `src/generated/v3Catalog.ts`.

- Source OpenAPI SHA-256: `00228196fe7203189cde2ad8c271c401c04bb6f6bd64a5e69659eab0b673856b`
- Total catalog endpoints: 314
- Read-only GET endpoints: 146
- Non-destructive write/action endpoints: 128
- Destructive write/action endpoints: 40

## Submission Posture

- Claude-visible semantic tools stay focused on Landing Pages and Orders.
- Generic catalog tools remain available for approved business-authenticated `/v3` coverage.
- `search` returns `execution_tool`, so write calls are split between `execute_safe` and `execute_destructive`.
- Destructive operations require the destructive tool annotation and are rejected by `execute_safe`.
- OAuth flow, storefront browser, OAuth billing, developer payout, and direct payment-gateway routes are excluded by generation and runtime checks.
- Web Analytics reporting uses `get` with `web_analytics:read`; customer privacy settings use `get` or `execute_safe` with the corresponding business scope. Dashboard self-traffic and public browser collection routes are excluded.
- Scalev API remains the authority for OAuth token validation, selected-business authorization, scopes, audit logs, and rate limits.

## Write Endpoints By Tag

| Tag | Write endpoints |
| --- | ---: |
| Business Products | 36 |
| WABA | 21 |
| Orders | 20 |
| Analytics Setup | 17 |
| Apps | 15 |
| Business Bundles | 13 |
| Landing Pages | 8 |
| Business Customers | 7 |
| Business Stores | 5 |
| Transactional Email | 5 |
| Storefront Setup | 4 |
| WhatsApp Integrations | 4 |
| Business Users | 3 |
| Discounts | 3 |
| Shipping | 3 |
| Subscriptions | 2 |
| Checkout Intents | 1 |
| Customer Privacy | 1 |

## Destructive Endpoints

| Method | Path | Operation | Summary |
| --- | --- | --- | --- |
| DELETE | `/v3/bundles/{bundle_id}/bundle-price-options/{id}` | `deleteBundlePriceOption` | Delete a bundle price option |
| DELETE | `/v3/bundles/{bundle_id}/follow-up-chats/{id}` | `deleteBundleFollowUpChat` | Delete a bundle follow-up chat |
| DELETE | `/v3/bundles/{bundle_id}/partners/{id}` | `deleteBundlePartner` | Remove a bundle partner |
| DELETE | `/v3/bundles/{id}` | `deleteBundle` | Delete a business bundle |
| DELETE | `/v3/course-contents/{uuid}` | `deleteCourseContent` | Delete a course content item |
| DELETE | `/v3/course-sections/{uuid}` | `deleteCourseSection` | Delete a course section |
| DELETE | `/v3/customers/{customer_id}/addresses/{id}` | `deleteBusinessCustomerAddress` | Delete a business customer address |
| DELETE | `/v3/discount-codes/{id}` | `deleteDiscountCode` | Delete a discount code |
| POST | `/v3/emails` | `sendEmail` | Send or schedule a transactional email |
| POST | `/v3/emails/{id}/cancel` | `cancelEmail` | Cancel a scheduled email |
| POST | `/v3/emails/batch` | `sendEmailBatch` | Submit up to 100 emails atomically |
| DELETE | `/v3/fb-pixels/{id}` | `deleteFacebookPixel` | Delete a Facebook pixel |
| DELETE | `/v3/google-ads/destinations/{id}` | `disableGoogleAdsDestination` | Disable a Google Ads destination |
| DELETE | `/v3/gtm/{id}` | `deleteGtmContainer` | Delete a Google Tag Manager container |
| DELETE | `/v3/hosted-apps/{id}` | `archiveHostedApp` | Archive an unpublished Apps project |
| DELETE | `/v3/kwai-pixels/{id}` | `deleteKwaiPixel` | Delete a SnackVideo pixel |
| POST | `/v3/orders/{id}/duplicate` | `duplicateOrder` | Duplicate and cancel an order |
| POST | `/v3/orders/cancel-awb` | `cancelOrderAwb` | Cancel airway bills for orders |
| POST | `/v3/orders/delete` | `deleteOrders` | Delete orders in bulk |
| DELETE | `/v3/pages/{id}` | `deleteLandingPage` | Delete a landing page |
| DELETE | `/v3/pages/{page_id}/page-displays/{display_id}` | `deleteLandingPageDisplay` | Delete a landing page display |
| DELETE | `/v3/products/{id}` | `deleteProduct` | Delete a business product |
| DELETE | `/v3/products/{product_id}/follow-up-chats/{id}` | `deleteProductFollowUpChat` | Delete a product follow-up chat |
| DELETE | `/v3/products/{product_id}/knowledge-items/{id}` | `deleteProductKnowledgeItem` | Delete a product knowledge item |
| DELETE | `/v3/products/{product_id}/partners/{id}` | `deleteProductPartner` | Remove a product partner |
| PATCH | `/v3/products/{product_id}/remove-option-value` | `removeProductOptionValue` | Remove a single-value product option |
| DELETE | `/v3/stores/{id}` | `deleteBusinessStore` | Delete a business store |
| DELETE | `/v3/stores/{store_id}/bundle-price-options/{id}` | `detachBusinessStoreBundlePriceOption` | Remove a bundle price option from a business store |
| DELETE | `/v3/stores/{store_id}/public-api-keys/{id}` | `revokeStorefrontPublicApiKey` | Revoke a storefront public API key |
| DELETE | `/v3/stores/{store_id}/storefront/allowed-origins/{id}` | `revokeStorefrontAllowedOrigin` | Revoke a storefront allowed origin |
| POST | `/v3/subscriptions/{id}/cancel` | `cancelSubscription` | Cancel a subscription at period end |
| DELETE | `/v3/tiktok-pixels/{id}` | `deleteTiktokPixel` | Delete a TikTok pixel |
| DELETE | `/v3/variants/{id}` | `deleteProductVariant` | Delete one product variant |
| DELETE | `/v3/variants/{variant_id}/digital-product-files/{id}` | `deleteVariantDigitalProductFile` | Delete a variant digital product file |
| DELETE | `/v3/variants/{variant_id}/knowledge-items/{id}` | `deleteVariantKnowledgeItem` | Delete a variant knowledge item |
| DELETE | `/v3/waba-accounts/{id}` | `deleteWabaAccount` | Delete a WABA account |
| DELETE | `/v3/waba-accounts/{unique_id}/quick-replies/{id}` | `deleteQuickReply` | Delete a WABA quick reply |
| DELETE | `/v3/waba-accounts/{waba_unique_id}/customers/{wa_user_id}/messages/{wamid}` | `deleteWabaMessage` | Delete a WABA customer message |
| DELETE | `/v3/waba-customer-tags/{id}` | `deleteWabaCustomerTag` | Delete a WABA customer tag |
| DELETE | `/v3/whatsapp-integrations/{id}` | `deleteWhatsappIntegration` | Delete a WhatsApp integration |
