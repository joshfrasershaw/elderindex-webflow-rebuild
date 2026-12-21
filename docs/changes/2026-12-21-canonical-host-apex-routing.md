# 21 December 2026 — canonical host and apex routing remediation

## Reason
Technical SEO follow-up after the October/November production indexability incident found canonical-host drift and duplicate hostname serving.

## Findings
- The launch contract selected `https://www.elderindex.co.uk` as the production canonical.
- The 9 November noindex hotfix changed the default `SITE_URL` fallback to the apex host.
- `scripts/production.mjs` also pinned the apex host.
- Cloudflare had both apex and www custom domains attached directly to the content Worker, despite the repository containing a prepared apex-to-www redirect Worker.

## Remediation
- Restored the default canonical origin to `https://www.elderindex.co.uk`.
- Aligned the isolated production build helper to the same www origin.
- Added regression tests for the default and production-build canonical host.
- Deployed the dedicated `elderindex-public-apex` redirect Worker and rebound `elderindex.co.uk` to it.
- Kept `www.elderindex.co.uk` attached to the website Worker.
- Apex requests now permanently redirect to the corresponding www URL while preserving path and query.

## SEO effect
This establishes one content-serving hostname and one canonical origin for HTML canonicals, sitemap URLs, structured data and social metadata. It removes duplicate apex/www serving and avoids conflicting hostname signals during index recovery.

## Rollback
If the redirect Worker fails, restore the apex custom-domain binding to the website Worker temporarily. Do not change the canonical origin away from www unless the entire hostname strategy, sitemap, redirects and external Search Console configuration are deliberately migrated together.
