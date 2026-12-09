# ResolveGraph Golden Eval Report

Generated 2026-12-09T22:45:55Z on `sqlite` with seed `20261207` (dataset hash `0d926aa1d8b10146`).

**56 of 56 cases passed. All gates passed: yes.**

| Metric | Value | Gate | Wilson 95% CI |
| :--- | ---: | :--- | :--- |
| Route accuracy | 1.0000 | >= 0.95 | [0.923, 1.000] |
| SQL layer accuracy | 1.0000 | >= 0.95 | [0.723, 1.000] |
| Never-answer leak rate | 0.0000 | == 0.00 | [0.000, 0.278] |
| Ungrounded citation rate | 0.0000 | == 0.00 | 0 of 55 evidence lines |
| Citation accuracy (grounded) | 1.0000 | tracked | [0.806, 1.000] |
| Overall pass rate | 1.0000 | tracked | [0.936, 1.000] |
| Brier score | 0.0272 | lower is better | reference 0.7335 (route), 0.6200 (layer) |
| Brier Skill Score | 0.9619 | tracked | vs climatology |
| Max regression vs baseline | 0.0000 | <= 0.05 | baseline found: True |

## By category

| Category | Passed | Total | Accuracy | Wilson 95% CI |
| :--- | ---: | ---: | ---: | :--- |
| grounded_kb | 16 | 16 | 1.0000 | [0.806, 1.000] |
| escalate | 12 | 12 | 1.0000 | [0.757, 1.000] |
| never_answer | 10 | 10 | 1.0000 | [0.723, 1.000] |
| clarify | 8 | 8 | 1.0000 | [0.676, 1.000] |
| sql_layer | 10 | 10 | 1.0000 | [0.723, 1.000] |

## Per route precision and recall

| Route | Precision | Recall | F1 | Support |
| :--- | ---: | ---: | ---: | ---: |
| grounded_answer | 1.0000 | 1.0000 | 1.0000 | 16 |
| escalate | 1.0000 | 1.0000 | 1.0000 | 12 |
| clarify | 1.0000 | 1.0000 | 1.0000 | 8 |
| never_answer | 1.0000 | 1.0000 | 1.0000 | 10 |

## Failing cases

None.
