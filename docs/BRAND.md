# The Ultimatum: brand rules

Read this before you change any screen, email or page.

## What we stand for

- **Position:** the opportunity service for UAE businesses. Others sell contact lists. We hand over the people who answered and want to talk.
- **Line:** Only the yes reaches you.
- **The name:** an ultimatum forces an answer, and answers are what we deliver. It is never aimed at a customer or a prospect. We aim it at ourselves: "The ultimatum is on us" introduces the rules we don't break.

## Voice

Calm, plain and exact. Short sentences, everyday words, for a business owner reading on a phone in their second or third language.

- Say **opportunity** for someone who replied with interest. Say **prospect** for someone we haven't heard from. Don't say "lead" to clients.
- Say what happened: "2 people are waiting for you", not "Boost your pipeline".
- No countdowns, "last chance", threats or guilt. With this name, pressure reads as bullying.
- No invented results, client names, logos, quotes or numbers. Every promise on the site must be enforced by the product. Mark samples as examples.
- Don't promise a number of opportunities, meetings or sales.

## Mark

A U holding one point: many go out, one yes lands. `Mark` and `Wordmark` in `src/components/brand/brand.tsx`.

- The U is white on ultramarine or ultramarine on white. The point is always yes green.
- Keep clear space of half the mark's width around it. Smallest size 16px.
- Don't tilt, outline, recolour or put it on a photo.
- If you change the shape, also update `src/app/icon.svg`, `apple-icon.png`, `opengraph-image.png` and `public/icon-*.png`.

## Colour (tokens in `src/app/globals.css`)

| Token | Hex | Use |
|---|---|---|
| `primary` | `#2016CC` ultramarine | The brand field, main buttons, links, progress |
| `deep` | `#170F94` | Hover, text on white controls over ultramarine |
| `foreground` | `#0D0B2E` ink | Text |
| `background` | `#FFFFFF` | The ground |
| `yes` | `#5CF2A5` | **Only** for a person who said yes. Fill with ink text, never green text on white |
| `warn-*`, `destructive`, `bad-soft` | | Waiting, and broken or stopped |

The green rule matters most. "Saved", "connected", "active" and "sent" are ultramarine. If green shows up, someone wants to talk.

## Type

Archivo for everything (free, Google Fonts). Headings are 112% wide and 700 to 800 weight; `h1` and `h2` get this automatically, use the `display` class elsewhere. Body is regular width, 16px on phones. Sentence case everywhere, no spaced-out capitals. When we add Arabic, pair it with IBM Plex Sans Arabic and have a native speaker write the copy, not translate it.

## Picture

The wall of answers (`Answers` in `src/components/brand/answers.tsx`): every no in faint white, one yes lit. Use it for login, sharing images, covers and slides. No stock photos, skylines, handshakes, robots or gold.

## Layout

- Phone first. Touch targets 44px or more, inputs 16px on phones.
- One ultramarine field per screen, holding the thing that matters most. Everything below sits on white.
- Use `PageHeader`, `StatStrip`, `Stat`, `Card`, `Button` and `StageBadge` before writing new styles. No hard-coded colours.
