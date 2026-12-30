# https://alex-repair.com/claude
`claude-connector.php` goes to the root of sqlm34/Alex-Appliance-Repair (the company site, PHP on Hostinger), with one line in its `.htaccess` after the canonical host rules:

    RewriteRule ^claude/?$ /claude-connector.php [L]

Why: for a connector added by address, Claude shows the icon that Google keeps for the address's main domain (seen in developers' reports, github.com/anthropics/claude-ai-mcp/issues/152, still open Dec 24, 2026; not in Anthropic's docs) and ignores icons that the server sends.
`workers.dev` belongs to Cloudflare, so the round logo can't appear there. For alex-repair.com Google already holds it (seen Dec 30, 64 x 64); for aleksappliancerepair.com it holds none.
Anthropic's review checklist also says the server's domain should match the service.
Undo: revert 0052bd1, then fbde893 there. The workers.dev address keeps working either way.
