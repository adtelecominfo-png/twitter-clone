---
name: RUNSecrets product direction
description: User-stated product concept and starting-point constraint.
---

The user calls the website RUNSecrets. It is for students, with account creation and randomly assigned anonymous identities, and Twitter/X-style features for sharing secrets and leaks. Use the imported Twitter clone as the starting point. The user has specified Supabase for the database and related backend services.

**Why:** The user chose this existing code to make building their idea easier.

**How to apply:** Preserve this product direction when interpreting the detailed requirements, and use Supabase rather than the imported MongoDB backend. Do not assume profile anonymity guarantees security or untraceability.

The user has removed phone-number registration/login and SMS from RUNSecrets' requested feature scope.

**Why:** The user explicitly asked to remove phone/SMS from the product.

**How to apply:** Do not build phone-number auth, verification, or SMS settings/delivery unless the user changes this scope. This does not change the requirement to test responsive layouts on phone-sized screens or to keep registered email/phone data private if any exists.

Student verification is a manual review: a school email is evidence to inspect, never automatic proof. Only MFA-approved school reviewers can decide; they do not get general moderation, real sign-in identities, or private messages. Remove the submitted school email from the request record when a decision is saved; no student-ID documents are collected.

**Why:** SMTP/domain verification is not configured, and collecting identity documents would add sensitive data without being necessary for this review flow.

**How to apply:** Keep verification status pending until a reviewer independently confirms enrollment. Keep only the public verified-student boolean after approval and do not describe this manual flow as email-verified.

Students may change their anonymous handle once every 30 days. Reserve former handles privately without storing a former-to-current account mapping; do not redirect old profile URLs to the new identity. Existing posts and replies display the current handle, so the change is not a content-erasure or anonymity guarantee.

**Why:** Redirecting public aliases would directly connect old and new identities, while reusing an old alias could send historical links to another student.

**How to apply:** Keep the cooldown and server-side reservation checks; clearly warn users that old URLs stop working and existing posts update to the new handle.

Public anonymous handles should be short and readable, not an alias followed by the full account UUID.

**Why:** The user rejected the long UUID-based tags as absurd.

**How to apply:** Keep generated public tags independent of account IDs and collision-safe. Preserve account ownership and previously shared profile links when shortening existing automatic tags.

The user wants an original Gen Z visual design and the full supplied feature brief integrated across the actual site rather than only a visual prototype. They clarified that the home feed and interactions should still work like Twitter/X, using the imported clone as the basis.

**Why:** The user rejected copied visual branding, then explicitly corrected a landing-style redesign that changed the familiar social experience too much.

**How to apply:** Differentiate styling and branding, not the fundamental feed-first experience. Keep the familiar home feed and For you/Following interactions. Comments belong on dedicated post pages, not expanded inline in feeds. Use the user's [Twitter-clone screenshots](https://github.com/TheAlphamerc/flutter_twitter_clone/tree/master/screenshots) as the layout reference rather than guessing from memory. All 22 sections of the original uploaded brief remain in scope except phone-number authentication and SMS, which the user later removed; screenshots do not narrow the remaining scope. The user explicitly repeated that everything still in scope must be implemented. Track unfinished capabilities honestly, and never substitute mock accounts or fake successful interactions for connected features.

Implement approved RUNSecrets feature work in the main workspace; do not hand it to a separate task agent.

**Why:** The user explicitly said to build everything here and noted this is how they have always worked.

**How to apply:** Keep implementation and verification in this Repl unless the user changes this instruction.

Maintain RUNSecrets' existing colours while matching the screenshot layouts on the other pages. Keep the existing signup and sign-in design unchanged.

**Why:** The user said "maintain our colour" and explicitly approved the current signup/sign-in design as "peak".

**How to apply:** Exclude signup and sign-in from layout redesigns, including indirect changes through shared styles.

Only the bottom floating + button should open the post dialog, on both desktop and mobile. Remove the inline homepage composer.

**Why:** The user explicitly corrected the nonfloating posting controls and the composer occupying the home feed.

**How to apply:** Preserve this posting interaction when changing the feed or responsive navigation; do not add competing post-dialog entry points.

All password fields must have show/hide eye controls, and authentication emails must use RUNSecrets templates rather than default Supabase templates.

**Why:** The user explicitly requested both as standing requirements for this website.

**How to apply:** Apply these requirements to login, signup, recovery, settings, and future password or authentication-email flows.

Check responsiveness visually on populated signed-in screens, not only empty guest pages or document overflow measurements.

**Why:** The user repeatedly asked for responsive layouts after clipped account handles and cramped controls passed the earlier overflow-only checks.

**How to apply:** Inspect every affected route at narrow phone, tablet, and desktop widths. Large screens should use the available viewport rather than a narrow centered app; keep controls and content compact enough to fit phone screens. Include long generated handles/content, open menus, forms, replies, and short viewport or keyboard states before claiming the UI is responsive. Compact empty timelines and authentication callback pages are valid screens; do not judge readiness by a minimum amount of page text.

Removing a comment must preserve other students' replies rather than deleting their contributions through the parent link.

**Why:** Owning a comment should not grant ownership of other students' replies.

**How to apply:** Keep this boundary when adding future comment deletion or moderation flows; an entire post's removal remains a separate action.
