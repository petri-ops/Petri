# Reference Analysis

## Step 1: Separate observation from borrowing
Observed (layout, hierarchy, density, color role, motion, state) vs Borrowable (reusable on Petri). Never "make it look like this site".

## Step 2: Extract design atoms only
Allowed: hierarchy; spacing/alignment; primary vs secondary action; empty/loading/error; motion timing/feedback; a11y affordances. Forbidden: logos, brand marks, copy, illustrations; whole-page layouts or exact component skins; hardcoded colors/fonts; external code before license review.

## Step 3: Map to tokens
color → `--petri-*`; font → charter scale; border → input/card/divider; motion → `--petri-duration-*`/`--petri-ease-*`; component → existing or new.

## Step 4: Record provenance
URL/filename, author/site, license; unknown → `license_unknown`, no code import. Internal: no runtime dep; product: cite source.

## Step 5: Decide product vs internal
Product or internal reference: adoption beyond reference needs the dependency-change checklist + user ruling + a targeted acceptance gate.
