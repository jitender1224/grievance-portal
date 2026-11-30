# Candidate exercises

## A. Read and trace (30 min)
Open the kit. Draw the pipeline from memory. For the request *"add a /orders/:id/cancel endpoint"*
write the skill matrix you would publish, the gates you would grill, and the review table rows.

## B. Adapt the kit (60 min)
Pick a small repo (yours or a sample). Fill in `knowledge/stack.md` and `standing-rules.md`
(5 rules, each with a reason). Turn `add-feature-slice` into a real craft skill for one layer.
`node scripts/validate-skills.mjs` must pass.

## C. Run the pipeline with your AI tool (90 min)
Prompt: "Add product search with filters and cursor pagination." Insist the assistant:
route -> matrix -> plan -> grill (one question at a time) -> implement -> review table -> verify table.
Deliver: the plan file, the matrix, the review/verify tables, and 3 AI mistakes you caught.

## D. Break the process (30 min, with a partner)
Partner plants: a skill that copies a playbook instead of linking, a contradiction between
`stack.md` and a rule, and a GAP. Find all three; explain which pipeline step should catch each.

## Self-check
- Why is route-task separate from resolve-skills?
- Where does a rule live: skill, knowledge, rule file or ADR? Give one example of each.
- What happens when two knowledge files contradict?
- Why must done require evidence, not a claim?
- When is skills-first overkill? (one-line typo fix - say so, but still route.)
