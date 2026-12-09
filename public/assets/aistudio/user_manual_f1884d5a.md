# 📖 Lumad Lingua - Official User Manual & System Documentation

**System Title:** Lumad Lingua (Mansaka Language Preservation Platform)  
**Document Version:** 1.0.0 (Final Release)  
**Document Type:** Official User Manual, Technical Guide & Operating Manual  
**Publication Date:** May 2026  
**Institutional Affiliation:** Davao de Oro State College / Mindanao Heritage Institute  

---

## 📑 Table of Contents

1. [Cover Page & Official Branding](#1-cover-page--official-branding)
2. [System Introduction, Overview & Intended Users](#2-system-introduction-overview--intended-users)
3. [Minimum Hardware & Software Requirements](#3-minimum-hardware--software-requirements)
4. [System Access & Installation Instructions](#4-system-access--installation-instructions)
5. [Account Registration, Login & Email Verification](#5-account-registration-login--email-verification)
6. [Forgot Password & Password Reset Instructions](#6-forgot-password--password-reset-instructions)
7. [Comprehensive Step-by-Step Module Instructions](#7-comprehensive-step-by-step-module-instructions)
   - 7.1. [Guest Exploration Mode](#71-guest-exploration-mode)
   - 7.2. [Serpentine Curriculum Learning Path & Stages](#72-serpentine-curriculum-learning-path--stages)
   - 7.3. [Interactive Lesson Drills & Stamina System](#73-interactive-lesson-drills--stamina-system)
   - 7.4. [Daily Flashcards & Warm-up Drills](#74-daily-flashcards--warm-up-drills)
   - 7.5. [On-Device ML Pronunciation Lab](#75-on-device-ml-pronunciation-lab)
   - 7.6. [Mansaka Dictionary & Slow-Motion Reference Player](#76-mansaka-dictionary--slow-motion-reference-player)
   - 7.7. [Lingua Duels PvP Arena](#77-lingua-duels-pvp-arena)
   - 7.8. [Ancestral Rewards Shop](#78-ancestral-rewards-shop)
   - 7.9. [Streak & XP Dashboards](#79-streak--xp-dashboards)
   - 7.10. [Cultural Achievements & Badges](#710-cultural-achievements--badges)
   - 7.11. [Educator Classroom Dashboard](#711-educator-classroom-dashboard)
   - 7.12. [App Settings, Custom Themes & Elder Mode](#712-app-settings-custom-themes--elder-mode)
8. [User Roles & Perspectives Guide](#8-user-roles--perspectives-guide)
9. [System Screenshots & Operational Diagrams](#9-system-screenshots--operational-diagrams)
10. [Troubleshooting & Frequently Asked Questions](#10-troubleshooting--frequently-asked-questions)
11. [PDF Conversion & Submission Guidelines](#11-pdf-conversion--submission-guidelines)

---

## 1. Cover Page & Official Branding

```
================================================================================
                                   🌿 LUMAD LINGUA
                  MANSAKA LANGUAGE PRESERVATION PLATFORM

                          OFFICIAL USER MANUAL (v1.0.0)
                         Capstones & Product Documentation
================================================================================

App Logo: Lumad Lingua Seedling Emblem (assets/images/logo_2.png)
Canvas Color: #FEF8ED (Cream)
Header Tone: #1E3A22 (Forest Green)
Accent Gold: #FFC200 (Gamification Gold)
Crimson Accent: #A91D3A (Cultural Crimson)
Typography: Nunito / Google Fonts

Affiliation: Davao de Oro State College / Mindanao Heritage Institute
Author: Lumad Lingua Engineering & Linguistic Team
================================================================================
```

---

## 2. System Introduction, Overview & Intended Users

### 2.1. System Overview
**Lumad Lingua** is a cross-platform gamified educational mobile application built in Flutter (Dart 3) dedicated to preserving, teaching, and celebrating the indigenous **Mansaka language** and cultural heritage of Mindanao, Philippines.

### 2.2. Purpose
Lumad Lingua solves indigenous language loss by combining modern gamification mechanics (streaks, hearts, XP, shop rewards, PvP duels) with on-device machine learning speech processing (16-bit PCM analysis, DTW time warping, HMM Viterbi log-likelihood scoring, and autocorrelation pitch contours).

### 2.3. Intended Users & Beneficiaries
- **Learners & Youth:** Gamified drills, crystal rewards, avatar frame customization, and competitive duels.
- **Elders & Native Speakers:** Cultural custodians who provide reference audio and validate language accuracy.
- **Educators & School Administrators:** Class join codes (`MANSAKA101`), student roster progress analytics, and class announcements.
- **Linguists & Researchers:** Digital Mansaka-English dictionary with slow-motion audio reference controls.

---

## 3. Minimum Hardware & Software Requirements

| Component | Minimum Requirement | Recommended Specification |
| :--- | :--- | :--- |
| **Operating System** | Android 8.0 (Oreo / API 26+) or iOS 14.0+ | Android 12+ / iOS 16+ |
| **Processor** | Quad-Core 1.5 GHz 64-bit ARM | Octa-Core 2.0+ GHz ARM |
| **RAM** | 2.0 GB RAM | 4.0 GB+ RAM |
| **Storage** | 150 MB available internal storage | 300 MB available internal storage |
| **Audio Hardware** | Built-in Microphone & Speaker | HD Stereo Headset / Microphone |
| **Network** | 100% Offline functional for lessons & ML; 3G/4G/Wi-Fi for Cloud Sync & PvP | High-Speed Wi-Fi / LTE |

---

## 4. System Access & Installation Instructions

### 4.1. Installing the Android APK
1. Download `lumad_lingua_v1.0.0.apk` from the official web landing page or distribution portal.
2. Go to **Settings** -> **Security** on your Android device and toggle **"Allow installation from unknown sources"**.
3. Locate the downloaded file in your **Downloads** manager and tap to install.
4. Open **Lumad Lingua** from your app menu.

### 4.2. Running on Web / Browser
- Navigate to `https://lumadlingua.github.io` in Chrome, Edge, Firefox, or Safari.

---

## 5. Account Registration, Login & Email Verification

### 5.1. Creating a New Account
1. Launch Lumad Lingua and tap **"Get Started"** or **"Register"** on the Welcome Screen.
2. Enter your **Full Name**, **Valid Email Address**, and **Password** (must contain at least 6 characters).
3. Tap **"Create Account"**. A confirmation email is dispatched automatically via Firebase Authentication.

### 5.2. Logging In
1. Open the Login Screen (`/login`).
2. Enter your registered email address and password.
3. Tap **"Sign In"**. Your user profile, total XP, streak count, and unlocked inventory will sync automatically.

### 5.3. Email Verification
- Check your inbox for the Firebase verification email and click the verification link before accessing online PvP duels or classroom features.

---

## 6. Forgot Password & Password Reset Instructions

1. On the Login Screen, tap **"Forgot Password?"** (`/forgot-password`).
2. Type your registered email address into the input field.
3. Tap **"Send Reset Link"**. A password reset email containing a secure link will be sent to your email.
4. Click the link in your email, set a new password, and return to Lumad Lingua to sign in.

---

## 7. Comprehensive Step-by-Step Module Instructions

### 7.1. Guest Exploration Mode
- **Access:** Tap **"Explore as Guest"** on the splash screen.
- **Capabilities:** Full access to serpentine learning path, dictionary, pronunciation lab, and offline drills.
- **Security Lock:** Purchasing shop items or joining online classrooms will prompt a `GuestLockDialog` requesting account registration.

### 7.2. Serpentine Curriculum Learning Path & Stages
- **Navigation:** Accessible from the main bottom navigation tab **"Learn"** (`/learn`).
- **Workflow:** Winding serpentine curriculum map displaying units and stages:
  - 🟢 **Available Checkpoint:** Tap to start lesson.
  - 🟡 **In-Progress Stage:** Active lesson checkpoint.
  - ⭐ **Completed Checkpoint:** Displays stars earned (1–3 ⭐).
  - 🔒 **Locked Checkpoint:** Complete previous lessons to unlock.

### 7.3. Interactive Lesson Drills & Stamina System
- **Stamina Hearts:** Starts each lesson session with 5 hearts (💖). Incorrect answers consume 1 heart.
- **Drill Types:**
  1. *Multiple Choice:* Tap the correct Mansaka translation.
  2. *Listening Comprehension:* Tap the play button and select matching text.
  3. *Word Arrangement:* Rearrange word chips into proper sentence order.
  4. *Word Matching:* Match Mansaka headwords with English equivalents.
- **Completion:** Finishing a drill awards XP (+15 to +50 XP) and Crystals (+5 to +25 💎).

### 7.4. Daily Flashcards & Warm-up Drills
- **Navigation:** Accessible from the Home screen banner or Quick Practice menu (`/daily-flashcards`).
- **Workflow:** Tap to flip flashcard between Mansaka headword and English translation. Swipe left/right to navigate cards.

### 7.5. On-Device ML Pronunciation Lab
- **Navigation:** Accessible via the bottom nav bar or `/pronunciation`.
- **Workflow:**
  1. Select a Mansaka phrase (e.g., *"Madyaw na masurom"*).
  2. Tap the **Play** button to listen to native elder reference audio (`1.0x`, `0.75x`, `0.5x`).
  3. Tap the **Microphone** button to start recording. An active live elapsed timer (`🔴 00:03`) and live audio waveform will animate.
  4. Tap the **Stop** button to finish.
  5. The app executes DTW acoustic time-warping and HMM sequence evaluation, displaying your accuracy score %, earned XP, and a dual-track pitch contour graph comparing your voice line against the native speaker!
  6. Re-recording prompts a confirmation dialog to prevent accidental overwrites.

### 7.6. Mansaka Dictionary & Slow-Motion Reference Player
- **Navigation:** Select the **"Dictionary"** tab (`/dictionary`).
- **Workflow:**
  - Search Mansaka or English terms in real time.
  - Filter by category (*Noun*, *Verb*, *Greeting*, *Phrase*).
  - Tap the bookmark star to save words to **Saved Bookmarks**.
  - Tap any word to view example sentences and toggle audio playback speeds (`1.0x`, `0.75x`, `0.5x`).

### 7.7. Lingua Duels PvP Arena
- **Navigation:** Select **"Arena"** (`/arena`).
- **Workflow:**
  - Tap **"Find Match"**. The 20-second active matchmaking timer queries Cloud Firestore.
  - If no human opponent joins within 20 seconds, a modal prompts you to battle against an **AI Rival Bot** or search again.
  - Answer speed-bonus drills to deplete your opponent's HP meter and win bonus crystals!

### 7.8. Ancestral Rewards Shop
- **Navigation:** Select **"Shop"** (`/shop`).
- **Inventory & Items:**
  - *Streak Freezes (🧊):* Protects daily practice streak if a day is missed.
  - *XP Double Boosters (⚡):* Extends 2x XP booster duration cumulatively by +24 hours.
  - *Cultural Frames & Badges:* Purchases and equips *Paratina Silver Frame*, *Gimbal Drum Frame*, *Datu Crest*, or *Kudlong Lute Pin 🪕*.
  - *Theme Passes:* Unlocks seasonal *Royal Crimson & Gold* or *Paya Crimson* themes.
  - *Daily Crystal Chest:* Claim +25 free crystals once per calendar day.

### 7.9. Streak & XP Dashboards
- **Streak Dashboard (`/streak`):** View 7-day streak history calendar, active streak freeze shields, and open Day-7 Mystery Reward Chests.
- **XP Dashboard (`/xp`):** Track total earned XP, weekly XP leaderboard rank, and ancestral rank title progress ranging from *Beginning Learner 📚* to *Datu Honor Elder 👑*.

### 7.10. Cultural Achievements & Badges
- **Navigation:** Select **"Achievements"** (`/achievements`).
- **Workflow:** View unlocked cultural badges (*First Words*, *7-Day Streak Master*, *Mansaka Scholar*, *PVP Arena Champion*).

### 7.11. Educator Classroom Dashboard
- **Navigation:** Accessible from Profile -> **Classroom Dashboard** (`/classroom/dashboard`).
- **Student Workflow:** Enter a teacher's class code (e.g. `MANSAKA101`) to join a class roster.
- **Educator Workflow:** View class community analytics, total class XP, student leaderboard, and post class announcements.

### 7.12. App Settings, Custom Themes & Elder Mode
- **Navigation:** Open Settings (`/settings`).
- **Options:**
  - Toggle **Dark Mode** / **Light Mode**.
  - Toggle **Elder Mode** (increases text scaling to `1.25x` for senior learners).
  - Toggle sound effects, haptic feedback, and custom theme accent colors.
  - Schedule daily practice notification reminders.

---

## 8. User Roles & Perspectives Guide

| Feature / Action | Learner Role | Educator Role | Guest Explorer |
| :--- | :--- | :--- | :--- |
| **Complete Drills & Earn XP** | ✅ Allowed | ✅ Allowed | ✅ Allowed (Local) |
| **Pronunciation ML Lab** | ✅ Allowed | ✅ Allowed | ✅ Allowed (Local) |
| **Buy & Equip Shop Cosmetics** | ✅ Allowed | ✅ Allowed | 🔒 Locked (Prompts Register) |
| **Join Class Roster** | ✅ Allowed | ✅ Allowed | 🔒 Locked (Prompts Register) |
| **Manage Class Analytics** | ❌ Read Only | ✅ Allowed | 🔒 Locked |
| **Cloud State & Sync** | ✅ Synced to Cloud | ✅ Synced to Cloud | ❌ Memory Only |

---

## 9. System Screenshots & Operational Diagrams

```
+------------------------------------+   +------------------------------------+
|  🐍 LESSON MAP (Learning Path)     |   |  🎙️ PRONUNCIATION LAB              |
|  [Stage 1: Greetings] ⭐⭐⭐       |   |  Phrase: "Madyaw na masurom"       |
|  [Stage 2: Family]    ⭐⭐         |   |  [ Native Audio Player 1.0x ]      |
|  [Stage 3: Numbers]   🟡 Current   |   |  [ 🔴 Recording Timer 00:04 ]      |
|  [Stage 4: Culture]   🔒 Locked    |   |  [ Dual Pitch Contour Graph ]      |
+------------------------------------+   +------------------------------------+

+------------------------------------+   +------------------------------------+
|  💎 ANCESTRAL REWARDS SHOP         |   |  🏫 CLASSROOM DASHBOARD            |
|  Crystals: 450 💎                  |   |  Class Code: MANSAKA101            |
|  [ Streak Freeze 🧊 - 150💎 ]      |   |  Total Class XP: 14,250 XP         |
|  [ Paratina Silver Frame 🖼️ - 220💎]|   |  Class Announcement: Read Lesson 3 |
|  [ Kudlong Lute Pin 🪕 - 130💎 ]   |   |  Roster: 18 Students Enrolled     |
+------------------------------------+   +------------------------------------+
```

---

## 10. Troubleshooting & Frequently Asked Questions

### Q1: Microphones permissions permanently denied?
- **Solution:** Go to Android **Settings** -> **Apps** -> **Lumad Lingua** -> **Permissions** -> Enable **Microphone**.

### Q2: I purchased a shop item while offline. Did I lose my crystals?
- **Solution:** No. The item is unlocked immediately offline, and the crystal balance reduction is saved locally to SQLite (`lumad_offline_queue.db`). It syncs automatically with Cloud Firestore as soon as you reconnect to internet.

### Q3: Why is my streak freeze not activating?
- **Solution:** Streak freezes consume automatically when you miss 1 calendar day. Ensure you have at least 1 streak freeze available in your shop inventory before the day ends.

---

## 11. PDF Conversion & Submission Guidelines

To submit this document in **.PDF format** for capstone evaluation:
1. Open this file (`docs/user_manual.md`) in VS Code, Android Studio, or any Markdown editor.
2. Press `Ctrl + Shift + P` and select **Markdown: Export to PDF** (or use Google Chrome to print `user_manual.md` to PDF).
3. Verify that all formatting, tables, section numbers, and checklists are preserved cleanly.
4. Rename exported file to `lumad_lingua_user_manual.pdf` and submit to LMS.
