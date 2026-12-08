# Distribution strategy and pilot plan

Recorded: September 16, 2026.

Status: discussion record and proposed product direction, not an implementation
specification or a claim that installers, mobile apps, synchronization, or a
public website already exist. Platform policies and prices below reflect the
sources checked during the discussion; verify them again before release.

## 1. Mission and decision criteria

Make Beit Midrash available as a contribution to the community: a free,
approachable personal Torah learning environment where people can organize
their home library, follow a learning plan, and make consistent progress.

The product should be presented as a personal place to learn, not primarily as
a video downloader. Suggested positioning discussed:

> Your personal Beit Midrash. Your library, your learning schedule, your pace.

For mobile and tablet use, a complementary promise is:

> Your Beit Midrash, even in airplane mode.

Evaluate distribution choices by:

- Ease of installation and everyday use for people without technical knowledge.
- Reach across computers, phones, and tablets.
- Reliable study with poor connectivity or no internet connection.
- Recurring operating costs and the ability to keep the product free.
- Privacy, ownership of the library, and preservation of learning progress.
- Ongoing support, platform requirements, and content-source restrictions.

The project owner explicitly asked **not to use refactoring or migration cost
as a deciding factor**. The existing codebase should not determine the product
direction merely because it would be easier to package.

## 2. What was agreed, recommended, and left open

| Topic | Status from the discussion |
| --- | --- |
| Community contribution and simple, attractive UX | Owner's stated goal |
| Desktop and mobile/tablet distribution | Both should be documented and considered |
| Offline study on trains and flights | Explicit target experience |
| A small pilot before broad public distribution | Accepted direction; participant count is not yet confirmed |
| Installation outside the stores for the small pilot | Accepted in principle, subject to the appropriate signing and device-registration requirements |
| Static website with an installation guide | Owner's intended distribution entry point |
| AI-assisted presentation/tutorial | Owner intends to prepare it; use screenshots from the actual installation flow |
| React Native with Expo for mobile | Recommended candidate, not a finalized technology decision |
| Electron for desktop | Packaging candidate, not a finalized technology decision |
| Accounts, cloud synchronization, and hosted media | Optional future capabilities; scope and providers are undecided |
| Open-source publication and donations for maintenance | Ideas discussed, not decisions about licensing or funding |

### Why the recommendation evolved

Initially, desktop packaging appeared attractive because the current app is
local. After excluding refactoring cost, a web app with playback from external
sources ranked first for broad reach and low media-hosting costs. The later
requirement to study offline on a phone or tablet changed the priority again.

The latest recommendation for that use case is:

1. An offline-capable mobile/tablet app for portable everyday learning.
2. A static website as the shared discovery, installation, and help entry point;
   an optional web learning experience can complement it.
3. A desktop app for large personal libraries and computer-based study.

This is one product with complementary delivery routes, not a commitment to
launch every platform at once. Desktop can lead the pilot if the selected
participants primarily use computers and existing local libraries.

## 3. Current baseline versus future distribution

The current project is a local web application with a React frontend, an
Express/Node backend, SQLite data, and local media/transcript files. Downloads
and local transcription rely on additional tools. The normal development setup
is not an end-user installer.

Existing product building blocks include lessons, series, playlists, playback
progress, learning tracks, a schedule, notes, and review features. Distribution
work should preserve these rather than confuse an installer with a new product.

In particular:

- A static host cannot run the current Node backend or its local download and
  transcription processes merely by uploading the frontend.
- A mobile app must work independently of the owner's laptop and local server.
- A public online service needs explicit user isolation, authentication,
  authorization, privacy controls, and backup design before deployment.
- Downloaded media on one device does not automatically become available on
  another device just because the progress is synchronized.

## 4. Route A: desktop application

### Intended experience

A person visits the website, downloads the correct installer, installs the app,
and starts learning. They should not need a terminal, Node, pnpm, Python, or
manual dependency setup.

Desktop is particularly suitable for:

- Managing a large personal audio/video library.
- Importing existing folders and organizing files into series or playlists.
- Studying downloaded material without an internet connection.
- Keeping private files and learning history on the user's own computer.
- Optional local transcription on suitable hardware.

### Packaging and distribution proposal

- Start with Windows and macOS installers if those match the pilot devices.
- Evaluate Electron as a packaging option; its distribution tooling covers
  packaging, signing, publishing, and updates. This is a candidate, not a final
  selection. [Electron distribution overview](https://www.electronjs.org/docs/latest/tutorial/distribution-overview).
- Bundle or manage the required runtime and media tools. Treat transcription
  models and heavier optional components as separate, clearly explained
  downloads rather than prerequisites for the first lesson.
- Keep application files separate from the user's database, media, and notes.
- Provide safe updates, a backup before database upgrades, and a recovery path
  that never silently replaces the user's library with an empty one.

The website can live on GitHub Pages and link to installers on GitHub Releases.
Pages is available for public repositories on GitHub Free and has static-site
usage limits. Releases is intended for versioned software downloads; each
release asset must be under 2 GiB. Do not put large installers in the Pages site
or treat it as video hosting. [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits),
[GitHub Releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases).

## 5. Route B: mobile and tablet application

### Intended experience

The reference experience is downloading episodes before a trip: prepare lessons
at home, then study on a train or plane without a laptop or reliable internet.
This is a UX analogy, not a promise to support downloading every online source.

Before travel:

- Add or select a lesson or series.
- Choose lessons to download, potentially the next few lessons in a playlist.
- Show required storage, download progress, failures, and an explicit
  "Available offline" state.
- Offer audio-only or quality options where the source permits them.

During travel:

- Open the app and local library without a network-dependent login gate.
- Play saved media and continue from the saved position.
- Read previously downloaded notes, captions, or transcripts.
- Save progress and new notes locally.
- Support background audio and appropriate device controls for supported,
  permitted media sources.

After reconnection:

- Resume supported interrupted downloads without creating duplicate lessons.
- If synchronization is enabled, merge pending progress and notes safely.
- Never require synchronization to finish before local learning can continue.

### Technical proposal

React Native with Expo is the first candidate to evaluate for iOS/iPadOS and
Android. Expo provides native file-system and media APIs, including configurable
background playback. Platform-specific download/background behavior still needs
implementation and testing; a cross-platform framework does not remove those
requirements. [Expo FileSystem](https://docs.expo.dev/versions/latest/sdk/filesystem/),
[Expo Video](https://docs.expo.dev/versions/latest/sdk/video/).

Run a small technical proof before committing to the framework: download a
permitted lesson, turn on airplane mode, close and reopen the app, and resume
playback from the saved point on both an iPhone and an Android device. Validate
a tablet layout as well. Native desktop support is a separate decision, not an
automatic consequence of this mobile choice.

Offline downloads must be intentionally retained files, not just temporary
player cache. Removing a downloaded copy should free storage without deleting
the lesson's identity, playlist membership, notes, or progress.

## 6. Mobile installation: pilot versus public release

### Proposed small-pilot route

| Platform | Pilot installation | Important condition |
| --- | --- | --- |
| iPhone / iPad | Ad Hoc signed build shared through an installation link | Each device must be registered and included in the provisioning profile |
| Android phone / tablet | Signed APK shared through a download link | The user authorizes installation from the source; follow applicable platform requirements |
| Desktop | Platform-specific installer from the website | Test signing, installation, upgrades, and data preservation on the target OS |

Ad Hoc requires a paid Apple Developer account. Apple permits up to 100
registered devices **per product family, per membership year**, not 100 people
per app. Adding a participant's iPhone or iPad requires updating the device list
and rebuilding or re-signing the relevant build. Registration may involve
processing time; do not promise instant installation for every new participant.
[Apple device registration](https://developer.apple.com/help/account/devices/devices-overview),
[Expo internal distribution](https://docs.expo.dev/build/internal-distribution/).

If Expo/EAS is selected, its internal distribution tooling can help with device
registration, signing, and shareable installation URLs. This remains a proposed
workflow; no account, credentials, or service plan has been selected here.

### Clarifying the installation method remembered by the owner

The owner previously installed an iPhone app by tapping a website link that
appeared to involve iTunes, then approving installation. The description is
consistent with an `itms-services` installation link, but the exact service has
not been identified.

Apple documents this mechanism for signed in-house apps: the link loads a
manifest that points to an IPA package. Despite the protocol name, the App Store
is not involved. The link itself does not bypass signing or determine who may
receive the app. [Apple website distribution documentation](https://support.apple.com/en-gb/guide/deployment/depce7cefc4d/1/web).

Enterprise distribution is intended for an organization's internal employee
apps, not an open community pilot. A small participant count does not make an
Enterprise certificate the appropriate route. Use our own eligible signing
arrangement, such as Ad Hoc, rather than depend on an unrelated organization's
certificate. Revoking an Enterprise certificate can stop the apps signed with
it from launching. [Enterprise eligibility](https://developer.apple.com/programs/enterprise/),
[certificate validation](https://support.apple.com/en-gb/guide/deployment/depce7cefc4d/1/web).

### Alternatives and later public distribution

- **TestFlight:** a beta-testing alternative with invitation/public links and
  feedback tools. Builds expire after 90 days; external testing involves Apple
  review requirements. It is not permanent distribution without uploading to
  Apple. [TestFlight overview](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview).
- **App Store and Google Play:** the recommended broad-public mobile routes
  after the pilot; the website can link directly to the listings.
- **Unlisted App Store distribution:** a possible direct-link route for an
  appropriate limited audience, subject to approval. It still requires App
  Review and is not the same as avoiding the store. Public discovery is more
  consistent with the long-term community-reach goal.
  [Unlisted distribution](https://developer.apple.com/support/unlisted-app-distribution/).
- **Regional alternative iOS distribution:** as checked for this discussion,
  direct installation of ordinary apps from developer websites is an EU route
  with eligibility requirements, not a general route for Israeli users.
  Alternative marketplace availability also varies by region. This is distinct
  from registered-device Ad Hoc testing.
  [Apple alternative distribution](https://support.apple.com/en-ie/118110).

## 7. Streaming, downloads, and content permissions

Three media models were discussed:

| Model | Benefit | Trade-off |
| --- | --- | --- |
| Playback from an external source | No need to store or relay the video ourselves | Depends on source availability, embedding support, connectivity, and player rules |
| Download permitted media directly to the user's device | Offline study and user-owned local storage | Requires download rights/support, device storage management, and reliable download handling |
| Host and stream media from our own infrastructure | More control over delivery | Adds storage, requests, processing, content permissions, and operational responsibility |

The initial proposal is **not** to become a centralized host for everyone's
video library. Prefer permitted source-to-device delivery and user-supplied
files. Hosted content and partnerships with Torah publishers can be considered
separately.

YouTube's official embedded player can support playback controls and progress
tracking without relaying video through our server. It is not a generic offline
download API. Do not promise ad-free playback, hidden/background playback, or
audio extraction from embedded YouTube videos: platform policies constrain
those capabilities. An embedded source may also be unavailable on a user's
filtered network. [YouTube player API](https://developers.google.com/youtube/iframe_api_reference),
[YouTube developer policies](https://developers.google.com/youtube/terms/developer-policies).

For distribution, distinguish stream-only lessons, downloadable lessons, and
user-imported files in the UI. Apple's review guideline 5.2.3 requires explicit
authorization from third-party sources for media-downloading functionality.
Existing technical download capability is not proof of redistribution rights or
store eligibility. [App Review guidelines](https://developer.apple.com/app-store/review/guidelines/#intellectual-property).

Giving away the software, publishing its source code, and redistributing lesson
content are separate decisions. Donation-based intentions do not replace
content permissions or platform requirements.

## 8. Static website and installation guide

The owner intends to create a short AI-assisted presentation/tutorial and put it
on a static website. The aim is that someone with no technical knowledge can
install and begin learning without live help.

Suggested website content:

1. A short explanation of the product and a few real screenshots.
2. Device selection: iPhone/iPad, Android, Windows, or macOS.
3. Pilot participation and any required device-registration instructions.
4. The correct installation link for that platform and build.
5. A short guide to the first lesson, playlist, and offline download.
6. Common problems and one clear way to ask for help or send feedback.

For Ad Hoc participants, clearly separate "Register your device", "Waiting for
an eligible build", and "Install". A tutorial cannot eliminate provisioning
requirements, and a static page needs an external registration workflow or a
manual process to collect requests. The page alone does not perform signing.

Guide requirements:

- Use actual screenshots from tested OS versions, with one action per screen.
- AI can help with wording, layout, and presentation; do not invent system
  dialogs or button names.
- Explain each required permission and why it is needed.
- Provide readable text instructions alongside a presentation or short video.
- Test with a person unfamiliar with the project, without verbal coaching.
- Revise the guide whenever the installation flow changes.

GitHub Pages is a suitable candidate for this informational website, with
GitHub Releases or the chosen build-distribution service hosting installation
artifacts. Do not publish signing keys, participant device identifiers, private
databases, personal media, or user notes in a public repository or release.

An optional web/PWA client can be offered separately. Adding a website to the
iPhone Home Screen creates a web app, not a native IPA installation. A PWA may
support offline features, but it should not be assumed to provide the same
large-download and background-media behavior without testing.
[Apple web-app installation](https://support.apple.com/en-euro/guide/iphone/iphea86e5236/ios).

## 9. Operating costs and sustainability

These are reference prices, not an approved budget or a guarantee of total
monthly cost. Taxes, regional pricing, quotas, build services, signing,
transactional email, backups, support, and usage growth may add costs.

| Item | Reference discussed | Implication |
| --- | --- | --- |
| Apple Developer Program | USD 99 per membership year | Required for the proposed iOS Ad Hoc route; eligible organizations may request a fee waiver |
| Google Play registration | USD 25 one-time | Relevant if publishing on Play; not a prerequisite for distributing a pilot APK directly |
| Static frontend hosting | Free tiers are available | Does not include unlimited backend work, media processing, or synchronization |
| Supabase | Free tier; Pro starts at USD 25/month | Optional example for accounts and metadata synchronization, not a chosen dependency |
| Cloudflare R2 Standard | USD 0.015 per GB-month, plus request charges; no egress fee | Optional hosted-media example, not part of the default pilot architecture |

Sources: [Apple membership](https://developer.apple.com/programs/enroll/),
[Google Play registration](https://support.google.com/googleplay/android-developer/answer/6112435?hl=en),
[Cloudflare Pages pricing](https://developers.cloudflare.com/pages/functions/pricing/),
[Supabase pricing and quotas](https://supabase.com/pricing),
[R2 pricing](https://developers.cloudflare.com/r2/pricing/).

For scale intuition, storing 1,000 GB continuously in R2 Standard is about USD
15/month for storage before the free allowance, excluding requests and any
transcoding, transcription, or other services. This is not a complete video
streaming budget. Free backend plans also have capacity and reliability limits;
for example, Supabase Free has limited database capacity, no included automatic
backups, and can pause after inactivity. See the pricing sources above.

The low-cost direction is local media and local progress first, with optional
cloud synchronization of smaller metadata later. Synchronizing metadata alone
does not synchronize media. Device storage and download data usage are still
costs to the user, even when the project does not pay for them.

Cloud transcription or AI processing should not be offered as an unlimited
project-funded feature without an explicit budget and usage limits. Optional
local processing, maintenance donations, and open-source contributions were
discussed as possible sustainability tools; none is a committed funding model.

## 10. Shared product and reliability requirements

- Maintain one lesson identity across display title, source metadata, local
  files, playlists, player, notes, and progress. A stream and a downloaded copy
  should not become unrelated lessons simply because delivery changes.
- Keep lesson names separate from list ordinals. Preserve real titles; use a
  numbered fallback only when the title is absent. Treat RTL layout explicitly.
- If multi-device sync is introduced, define conflict resolution and device
  identity rather than relying on filenames or last-response-wins behavior.
- Provide backup, restore, and library export/transfer before broad release.
- Test database upgrades from previously released versions. A failed request
  should show a loading/error state, not an apparently empty library.
- Preserve data when updating the application or deleting a downloaded copy.
- Keep the UI warm, calm, readable, and usable with larger text, touch, keyboard,
  and assistive technology. Validate phone and tablet layouts separately.
- Give the home screen a clear primary action: continue learning. Today's plan
  and contextual cards should support it without competing for attention.
- Make advanced management and transcription tools available when needed
  rather than mandatory steps before the first lesson.
- Encourage returning to study after a break without guilt-based messaging.

## 11. Proposed pilot scope and acceptance checks

Start with a small, known group. Suggestions of roughly 5-15 participants were
discussed; the actual count and device mix remain open. Include people who have
not seen the product and who are not especially comfortable with technology.

### First complete learning journey

Install from the guide, add a permitted lesson or import a file, place it in a
playlist, save it offline, learn part of it, close the app, and resume later.

### Acceptance checks before handing out the build

- [ ] Install on the actual target operating systems using the published guide.
- [ ] Complete iOS device registration and verify that the installation link
  matches a build containing that device.
- [ ] Add a lesson and retain its correct title when moving it into a playlist.
- [ ] Download permitted media and distinguish complete, partial, failed, and
  online-only items clearly.
- [ ] Start in airplane mode after closing and reopening the app; play a saved
  lesson without contacting the owner's computer or requiring a new login.
- [ ] Resume at the correct position and preserve offline notes and progress.
- [ ] Verify background audio for supported sources where it is part of the
  pilot promise; test interruptions and device locking.
- [ ] Handle a connection loss and low storage without presenting a partial
  file as a completed download or losing existing data.
- [ ] Remove a downloaded copy without deleting notes, progress, or membership
  in its playlists.
- [ ] Upgrade a pilot build while retaining the user's library and history.
- [ ] If sync is included, reconnect two devices and test conflicting updates.
- [ ] Verify backup/restore and provide a simple support/feedback path.

Measure successful first installs, successful offline learning sessions,
repeat use, and points where participants need help. The main success measure
is people returning to learn, not just installer-download counts. Collect only
the feedback or diagnostics needed, with appropriate disclosure and consent.

## 12. Open decisions and next steps

Before implementation or distribution, confirm:

1. Pilot participant count and actual phone, tablet, and desktop OS versions.
2. Whether an Apple Developer membership is already available and who owns the
   signing credentials and release process.
3. Whether the first pilot is mobile-led, desktop-led, or intentionally covers
   both; do not infer that every platform must launch simultaneously.
4. Which content sources explicitly support the proposed downloading and
   playback experience, and which are stream-only.
5. Whether the first pilot needs accounts or cross-device synchronization, or
   can use local data with export/backup.
6. Framework choice after the offline-playback proof on real devices.
7. Website/build hosting, installer signing and renewal, update procedures,
   and support ownership.
8. An operating budget and limits for any hosted storage, transcription, or AI.
9. Whether to publish source code, under which license, and how ongoing
   maintenance might be funded.

Suggested sequence: confirm pilot devices and media sources, prove the offline
journey, package the pilot builds, create the static website and screenshot-based
guide, test installation with an unfamiliar user, then invite the pilot group.
Use the results to decide how and when to expand to public distribution.
