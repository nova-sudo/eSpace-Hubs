# <REQ-ID> · <short name>

<!--
Client requirement to frontend tasks · template v1.0
Fill Sections 0-3 once. Repeat the Section 4 block for each task.
Small ticket (2 points or less, one component)? Use TEMPLATE-quick.md.
-->

## 0. Source and driver

- Client / contact:
- Captured by · date:
- Channel: call | email | doc | ticket
- Exact words:
  > "<what the client wrote or said>"
- Business driver (the result they want, not the feature):
- How we will know (scale · how measured · target):
- If we do nothing:

## 1. Clarify

| # | What is unclear | Question asked | Answer | Status |
| --- | --- | --- | --- | --- |
| 1 |  |  |  | open / answered |

Assumptions (each is a risk until confirmed):

| # | Assumption | Who confirms | By when |
| --- | --- | --- | --- |
| A1 |  |  |  |

## 2. Classify

- Type: [ ] new feature  [ ] change  [ ] defect  [ ] non-functional
- Surface: [ ] page  [ ] component  [ ] multi-step flow  [ ] global (nav, theme, auth)
- Roles affected, and who must not have access:
- Priority: client says ___ · team says ___
- Out of scope:

## 3. Decompose

| Module | Single responsibility | New or existing | Depends on | Owner |
| --- | --- | --- | --- | --- |
|  |  |  |  |  |

If a row needs the word "and", split it.

Data and contracts:

| Source (API, file, service) | What we assume about it | If that is wrong |
| --- | --- | --- |
|  |  |  |

## 4. Tasks

<!-- Repeat this block for each task. -->

### <REQ-ID>.<n> · <verb + object>

- Module:
- Type: UI | state | data | integration | infra
- What it does (not how):
- States. Tick and write a criterion, or strike out:
  - [ ] default
  - [ ] empty
  - [ ] loading
  - [ ] error
  - [ ] invalid input
  - [ ] forbidden
  - [ ] out of date (old tab, changed by someone else)
  - [ ] partial or fallback data
  - [ ] small screen
- Inputs and API contract:
- Limits (largest size, count, rate) and what happens beyond them:
- Acceptance criteria:
  - Given <context>, when <action>, then <visible result>
- Non-functional exceptions to the project standard:
- Depends on:
- Design (link · version date):
- Estimate, including the items below:
- Done when: [ ] tests  [ ] accessibility check  [ ] analytics  [ ] docs  [ ] reviewed

## 5. Traceability

| Clause of the request | Module | Task | Criterion | Test |
| --- | --- | --- | --- | --- |
|  |  |  |  |  |

Every clause has a task. Every task has a clause.

## 6. Ready to start

- [ ] Every open question is answered or listed as an assumption
- [ ] Every state is ticked with a criterion or struck out
- [ ] Every task is 5 points or less
- [ ] Client confirmed scope (name · date):
- [ ] Tech lead reviewed (name · date):

## 7. Change log (after sprint start)

| Date | What was added | Kind | Bottleneck (1-9) | Where it went |
| --- | --- | --- | --- | --- |
|  |  | missing requirement / new request / defect |  | this ticket / new ticket |
