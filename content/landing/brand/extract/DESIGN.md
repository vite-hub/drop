---
name: "Drop"
description: "Design tokens extracted from https://drop.vitehub.dev/"
colors:
  primary: "#0A0A0A"
  secondary: "#EF9645"
  surface: "#FFFFFF"
  on-surface: "#0A0A0A"
typography:
  headline-display:
    fontFamily: "Geist Variable"
    fontSize: "60px"
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: "-2.7px"
  headline-lg:
    fontFamily: "Geist Variable"
    fontSize: "30px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.75px"
  body-md:
    fontFamily: "Geist Variable"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "-0.5px"
  body-md-2:
    fontFamily: "Geist Variable"
    fontSize: "18px"
    fontWeight: 300
    lineHeight: 1.56
  body-md-3:
    fontFamily: "Geist Variable"
    fontSize: "18px"
    fontWeight: 400
    lineHeight: 1.63
  body-md-4:
    fontFamily: "Geist Variable"
    fontSize: "18px"
    fontWeight: 500
    lineHeight: 1.56
    letterSpacing: "-0.45px"
  headline-lg-2:
    fontFamily: "Geist Variable"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: 1.56
    letterSpacing: "-0.45px"
  body-md-5:
    fontFamily: "Geist Variable"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  label-md:
    fontFamily: "Geist Variable"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: 1.5
    letterSpacing: "-0.4px"
  body-md-6:
    fontFamily: "Geist Variable"
    fontSize: "16px"
    fontWeight: 500
    lineHeight: 1.5
  label-md-2:
    fontFamily: "Geist Variable"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.43
  label-md-3:
    fontFamily: "Geist Variable"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1.43
  body-md-7:
    fontFamily: "Geist Mono Variable"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.6
  body-md-8:
    fontFamily: "Geist Variable"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
  body-md-9:
    fontFamily: "Geist Variable"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1.5
  label-lg:
    fontFamily: "Geist Variable"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.33
  label-lg-2:
    fontFamily: "Geist Variable"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.33
  text-18:
    fontFamily: "Geist Mono Variable"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.67
  body-sm:
    fontFamily: "Geist Variable"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.33
  body-sm-2:
    fontFamily: "Geist Variable"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: 1.1
  body-sm-3:
    fontFamily: "Geist Mono Variable"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.33
  body-sm-4:
    fontFamily: "Geist Variable"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: 1.5
  body-sm-5:
    fontFamily: "Geist Variable"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.5
  body-sm-6:
    fontFamily: "Geist Mono Variable"
    fontSize: "10.5px"
    fontWeight: 400
    lineHeight: 2.29
  body-sm-7:
    fontFamily: "Geist Variable"
    fontSize: "10px"
    fontWeight: 400
    lineHeight: 1.6
  body-sm-8:
    fontFamily: "Geist Variable"
    fontSize: "10px"
    fontWeight: 500
    lineHeight: 1.5
  body-sm-9:
    fontFamily: "Geist Variable"
    fontSize: "9px"
    fontWeight: 600
    lineHeight: 1.33
  body-sm-10:
    fontFamily: "Geist Variable"
    fontSize: "9px"
    fontWeight: 400
    lineHeight: 1.5
  body-sm-11:
    fontFamily: "Geist Mono Variable"
    fontSize: "9px"
    fontWeight: 400
    lineHeight: 1.78
  body-sm-12:
    fontFamily: "Geist Variable"
    fontSize: "8px"
    fontWeight: 600
    lineHeight: 2
  body-sm-13:
    fontFamily: "Geist Variable"
    fontSize: "7px"
    fontWeight: 500
    lineHeight: 1.5
spacing:
  base: "4px"
  xs: "1px"
  sm: "2px"
  md: "4px"
  lg: "6px"
  xl: "8px"
  xxl: "10px"
  xxxl: "12px"
  xxxxl: "16px"
rounded:
  sm: "5px"
  md: "6px"
  lg: "8px"
  xl: "10px"
  full: "9999px"
components:
  button-observed:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.primary}"
    rounded: "{rounded.lg}"
    padding: "6px 12px"
    height: "32px"
---

# Design System

## Overview
Design tokens extracted from drop.vitehub.dev. The YAML front matter contains machine-readable values observed by Dembrandt when available; the sections below summarize the extracted evidence without redesigning or correcting the source site.

## Colors
- **Primary** (#0A0A0A): Elected: recurring call-to-action background (--ui-text-highlighted, --popover-foreground).
- **Secondary** (#EF9645): Observed color token extracted from the site's palette, semantic CSS, or component styles.
- **Surface** (#FFFFFF): Observed color token extracted from the site's palette, semantic CSS, or component styles.
- **On Surface** (#0A0A0A): Observed color token extracted from the site's palette, semantic CSS, or component styles.

## Typography
- **Headline Display**: Geist Variable, 60px, semi-bold
- **Headline Lg**: Geist Variable, 30px, semi-bold
- **Body Md**: Geist Variable, 20px, semi-bold
- **Body Md 2**: Geist Variable, 18px, light
- **Body Md 3**: Geist Variable, 18px, regular
- **Body Md 4**: Geist Variable, 18px, medium
- **Font URLs**: https://drop.vitehub.dev/_drop-ui/geist-latin-wght-normal.BgDaEnEv.woff2, https://drop.vitehub.dev/geist-cyrillic-ext-wght-normal.DjL33-gN.woff2, https://drop.vitehub.dev/geist-cyrillic-wght-normal.BEAKL7Jp.woff2, https://drop.vitehub.dev/geist-latin-ext-wght-normal.DC-KSUi6.woff2, https://drop.vitehub.dev/geist-latin-wght-normal.BgDaEnEv.woff2, https://drop.vitehub.dev/geist-mono-cyrillic-ext-wght-normal.X_5orZeX.woff2, https://drop.vitehub.dev/geist-mono-cyrillic-wght-normal.DiZS0aHC.woff2, https://drop.vitehub.dev/geist-mono-latin-ext-wght-normal.Bwz-egvJ.woff2, https://drop.vitehub.dev/geist-mono-latin-wght-normal.XN7g48iV.woff2, https://drop.vitehub.dev/geist-mono-symbols2-wght-normal.CO5SzqOn.woff2, https://drop.vitehub.dev/geist-mono-vietnamese-wght-normal.DadHysG0.woff2, https://drop.vitehub.dev/geist-vietnamese-wght-normal.6IgcOCM7.woff2, https://drop.vitehub.dev/instrument-serif-latin-400-italic.DKMiL14s.woff2, https://drop.vitehub.dev/instrument-serif-latin-400-italic.u__WvvIK.woff

## Layout
Observed spacing scale: 4px spacing scale.
- **Spacing tokens**: base 4px, xs 1px, sm 2px, md 4px, lg 6px, xl 8px, xxl 10px, xxxl 12px, xxxxl 16px

## Elevation & Depth
Observed box-shadow styles: rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0.05) 0px 1px 2px 0px; rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.1) 0px 1px 2px -1px; rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, oklch(0.922 0 0) 0px 0px 0px 1px inset, rgba(0, 0, 0, 0.05) 0px 1px 2px 0px

## Shapes
Observed rounded-corner tokens: sm 5px, md 6px, lg 8px, xl 10px, full 9999px.

## Components
- **Buttons**: Observed sample with radius 8px, background #FFFFFF, text #0A0A0A, padding 6px 12px, height 32px, border 0px solid oklch(0.145 0 0)

<!-- dembrandt v0.43.0 -->
