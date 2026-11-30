# Titan: a gym app that knows whether I trained

Notes on Titan, the training app I designed and built for my own phones. Code: [github.com/glamboyosa/titan](https://github.com/glamboyosa/titan), MIT licensed.

<div class="shots">
  <img src="/images/titan/today-light.jpg" width="390" height="844" alt="Titan's Today screen in light mode: the week strip and today's Chest + Triceps session." />
  <img src="/images/titan/session-dark.jpg" width="390" height="844" alt="An active session in dark mode: weight and reps steppers above a Log set button." />
</div>

## The one-minute version

Titan opens on today's session from the current training block. In the gym I log each set with two steppers, and a rest timer starts when I check one off. Next week, each exercise suggests a load from what I lifted this week.

It also answers a question most workout apps can't: did I actually train today? Titan pulls activities from Garmin and Strava and visits from the gym's check-in system, then checks them against what I logged. A day with logged sets or a recorded strength session counts as trained. A gym check-in with nothing logged shows as a visit, so I can see I went but didn't log. A planned day with no proof at all is missed.

There's no account and no server. Everything lives in SQLite on the phone, and logins stay in the phone's secure storage.

## Why it exists

Generic workout apps assume one plan, one device and one source of data. My training has four parts that don't fit that:

- **A lifting block that changes every week.** It's a four-day split with double progression: when every set hits the top of the rep range, the weight goes up.
- **Three runs a week on no fixed days.** The guided-run app I use doesn't sync to Strava or Garmin.
- **A Garmin I don't always wear.** So the watch alone undercounts.
- **The gym's door.** Its check-in system is the only reliable record of a visit on days without the watch.

I wanted one screen that brings these together and says whether today counts.

## What it does

- **Today:** the block, the week and its phase, a week strip, today's session and the runs left this week.
- **Plan:** the whole block as a calendar, with the deload week and away dates. Away days skip their sessions instead of counting as missed.
- **Logging:** one exercise at a time, with big steppers for weight and reps, a rest timer and the screen kept awake. Load is always logged per hand, and each exercise knows whether it's a single load, a pair of dumbbells or one side at a time, so the volume maths is right.
- **Flexible runs:** a weekly target with no fixed days. A run from Strava or Garmin is classified as long, speed or easy from its duration and pace. A one-tap "Ran today?" covers runs done without the watch. Unused run slots don't roll over or show as failures.
- **Attendance:** each past day shows as trained, visited or missed. Logged sets or a strength session from Garmin or Strava count as trained. A gym check-in alone counts as a visit. Runs are tracked separately, so a day can be both trained and ran.
- **AI blocks:** describe the next block in plain language, then accept or regenerate a preview. With an OpenAI key the app generates it against a JSON schema. Without one it opens ChatGPT with the prompt and reads back the pasted plan.
- **Recap:** a summary after each session, and a year recap with total volume, best lifts by estimated one-rep max, attendance and run minutes. It imports past Garmin strength sessions and can be shared as an image.

## How it's built

- Expo and React Native with Expo Router, TypeScript and SQLite.
- Strava, Garmin and the gym portal each sign in through their own login page. Titan keeps the resulting tokens in SecureStore and pulls when the app opens or on pull to refresh.
- The design is brutalist: Anton for display, JetBrains Mono for labels, Inter Tight for body text, hard borders, no shadows and one orange accent. Numbers use tabular figures so they don't shift as they change.
- Android ships as a sideloaded APK from EAS. iOS runs in Expo Go until it goes to TestFlight.

The [README](https://github.com/glamboyosa/titan#readme) covers setup, builds and exactly what data leaves the phone.
