# Verse wallpaper

Every morning this makes a lock-screen image for iPhone 17 Pro (1206 × 2622 px) from YouVersion's verse of the day in the NLT. The background is generated to suit the verse: storm, still water, night sky, sunrise, dawn, sea, field, rose dusk or horizon. Text sits between the clock and the torch/camera buttons, so nothing gets cropped.

It runs free on GitHub. Your iPhone downloads the image with a Shortcut and sets it as the wallpaper.

## One-off setup (about 30 minutes)

### 1. Get a YouVersion app key
1. Go to **platform.youversion.com**, sign in and register an app (non-commercial).
2. Copy the **App Key**.

### 2. Put this project on GitHub
1. Create a free account at **github.com** if you don't have one.
2. Click **New repository**, name it `verse-wallpaper`, set it to **Public**, and create it.
3. Click **uploading an existing file** and drag in everything from this folder, *including* the `.github` and `docs` folders. On a Mac, press Cmd + Shift + . in Finder to show the hidden `.github` folder. Commit.
   - If `.github` won't upload: choose **Add file → Create new file**, type `.github/workflows/daily.yml` as the name, paste in the contents of that file, and commit.

### 3. Add the key
**Settings → Secrets and variables → Actions → New repository secret**
- Name: `YVP_APP_KEY`  Value: your key

### 4. Turn on hosting
**Settings → Pages →** Source: *Deploy from a branch*, Branch: `main`, folder `/docs`. Save.
Your image address will be `https://YOUR-USERNAME.github.io/verse-wallpaper/today.png`

### 5. Run it once
**Actions → Daily verse wallpaper → Run workflow.** Wait about a minute, then open the image address above in Safari.

- **If it fails with "NLT is not enabled for this app key":** the log lists the Bibles your key can use. Either enable NLT for your app on the YouVersion platform, or add a secret `BIBLE_ID` with the id of the version you want.
- After this, it runs by itself at 03:15 UK time every day.

## iPhone Shortcut
1. Set today's image as your lock-screen wallpaper once by hand, so the current wallpaper is a photo.
2. In **Shortcuts → Automation → + → Time of Day**, pick 06:00, Daily, and **Run Immediately**.
3. Add these actions:
   1. **Text**: `https://YOUR-USERNAME.github.io/verse-wallpaper/today.png?d=` followed by the **Current Date** variable (format it as *Custom* `yyyyMMdd`). The date stops your phone from reusing yesterday's copy.
   2. **Get Contents of URL**: use the Text from step 1.
   3. **Set Wallpaper Photo**: Contents of URL, **Lock Screen**, with *Show Preview* off and *Crop to Subject* off.

## Notes
- The verse comes from YouVersion's official Platform API. YouVersion picks the verse, which is the same one you see in the Bible app.
- NLT text © Tyndale House Foundation. This is for personal, non-commercial use.
- GitHub may pause scheduled jobs in a repository with no activity for 60 days. If that happens you'll get an email, and one click in the Actions tab turns it back on.
- To try a design locally: `npm install`, then `node render.js --text "..." --ref "John 3:16 NLT" --out test.png`
