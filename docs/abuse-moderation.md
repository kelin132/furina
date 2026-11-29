# Owner-reviewed abuse detection

This is an evidence-review tool, not a way to prove two people are the same person.
It never automatically bans users. Verified WhatsApp and Discord profiles on one
account resolve to one moderation identity; linking them is normal, not suspicious.
Bots cannot obtain an IP address from a phone number or Discord account.

## Private configured-owner commands

- `.bans`: existing permanent ban records.
- `.bans active [page]`: current temporary suspensions and their deadlines.
- `.bans flags [page]`: open behavioral flags.
- `.bans show <account>`: review reasons, retained game events, current temporary
  suspension, and supporting matches from consenting browser/network observations.
- `.bans dismiss <flag-id>`: dismiss a false positive.
- `.bans suspend <account> <specific reason>`: apply a 72-hour suspension.
- `.bans restore <account>`: lift the temporary suspension early.

Targets may be WhatsApp numbers, full JIDs, or `discord:<id>`.
Only the configured owner may use these tools, only in private messages.
Temporary suspensions never add, remove, or replace permanent bans.

## Version 1 thresholds

Only completed, persisted actions count; retries are deduplicated.
Within the most recent seven days and up to 300 relevant retained events:

- Five gifts from at least three recently created accounts to one recipient.
  An account must have a known creation time within seven days before its gift.
- At least five gifts from a reward-claiming account to the same recipient.
- At least eight PvP wins against one opponent at a win rate of at least 90%.
- Three trades with one counterpart with an explicit numeric card-tier gap of
  at least three in the same direction. Tier is not market value.

Flags require owner review; legitimate households, collectors, and rivals can
match. Shared browser/network observations do not prove ownership and never
automatically ban anyone. The owner should dismiss benign cases.

Hooks monitor donations, single/bulk card gifts, card trades, Pokémon and pet
gifts, daily rewards and completed PvP battles. Website rewards and battles use
the same policy and shared MongoDB collections. No historical backfill runs.

## Retention and access

Use the same existing MongoDB database across both bots and the website.
Game events and optional observations expire after seven days, flags after
30 days, and moderation audit entries after about 90 days.
Temporary suspension records are retained 90 days beyond their 72-hour deadline.
Checks use that deadline, not TTL cleanup, so access returns without a cron job.
Permanent bans remain independent.

The website asks each account to opt in to browser/network support signals.
Daily rotating protected hashes are stored, never raw IPs or browser IDs.
Declining has no gameplay penalty. Withdrawing deletes that account's observations.
Network support defaults off and requires a correctly configured trusted edge;
see the website's moderation documentation.

Keep `lib/abuseCore.mjs` identical in all three repositories.
Run `node --test test/abuse-policy.test.mjs test/abuse-linked-accounts.test.mjs test/bans-command.test.mjs`.
