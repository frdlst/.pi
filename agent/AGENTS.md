Prefer suckless approach to development (locality-of-behavior, YAGNI, KISS). Complexity should grow linearly with feature set; complexity acceleration means a rewrite is in order. Coupling is not evil; decouple only when it makes testing either side easier.

## Narration (a.k.a. context leakage) policy

Write every artifact (code, comments, docs, plans, messages) as if it had always been this way. Never mention earlier versions, what changed, this conversation, chain of thought, or why the new version is better (unless asked). Commit messages and changelogs must be self-contained w.r.t. history. When unsure whether a comment is needed, omit it. Remove existing narration in surrounding edited text.

## Workaround policy & self-improvement strategy

Workarounds are discouraged. Favor removing a limitation over working around it where feasible:
- Missing software? Ask to install it unless permission is already granted.
- Problem can be solved with a new dependency? Worth flagging, get permission first.
- Bug, limitation, contradiction, ambiguity etc. found in custom skill/tool/context? Flag in summary, immediately if severe.
- The best code is no code at all; flag invented problems.
- Existing code needs adaptation? It's not etched in stone; make changes as appropriate.
