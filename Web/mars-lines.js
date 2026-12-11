/* MARS's recorded lines (Orbit 4.9). Every clip he can say, recorded once with tools/mars-voice.mjs into
   Orbit/Voice/<group>.<n>.mp3. A broadcast line is a few clips played back to back. No song or artist names:
   those are on screen. Changing a line's text means recording it again (delete its mp3 and rerun).
   Groups ending in .low/.mid/.high are tiers: humour picks the quip tier, honesty the observation tier. */
window.MARS_LINES = {
  "open.late": ["It's late. Good. Fewer distractions, better music.", "Late shift. Lucky for you, I don't sleep."],
  "open.morning": ["Morning. I've already done the hard part.", "Good morning. Your soundtrack's ready."],
  "open.afternoon": ["Afternoon. Let's fix the rest of your day.", "Good afternoon. I've got this."],
  "open.evening": ["Evening. Let's make it a good one.", "Good evening. Settle in."],

  "brief.2": ["About an hour, two legs. Trust me on the order.", "Here's the plan. An hour, two legs, zero filler."],
  "brief.3": ["About an hour, three legs. I've done the math so you don't have to.", "Here's the plan. An hour, three legs. Every one of them earned its spot."],
  "brief.4": ["About an hour, four legs. Familiar, new, forgotten, and home.", "Here's the plan. An hour, four legs. It flows. I made sure."],

  "observe.low": ["Honestly? Your library's in great shape. I barely had to touch it.", "You've got good taste. I'm mostly just pressing play."],
  "observe.mid": ["You've got a favorite artist, and they know it. I made room for a few others.", "I've been paying attention to what you play. It shows in here."],
  "observe.high": ["You play the same handful of songs a lot. This broadcast is a gentle intervention.", "One song has been carrying your whole week. I noticed. Everyone noticed.", "Your top artist is getting more airtime than the weather. I've rebalanced."],

  "quipBrief.mid": ["Sit back. I've got the wheel.", "Relax. This is what I'm good at."],
  "quipBrief.high": ["I ran the numbers. The numbers say I'm great at this.", "If anything goes wrong, blame the algorithm. I am the algorithm.", "Hands off the skip button. I've got this one."],

  "leg.1": ["Leg one."],
  "leg.2": ["Leg two."],
  "leg.3": ["Leg three."],
  "leg.4": ["Leg four."],
  "final": ["Final leg."],

  "familiar": ["Familiar. Songs you already love, in an order you'll love more.", "Familiar. The heavy hitters, warmed up properly."],

  "explore": ["Explore. Artists you've never played, picked off the back of what you love.", "Explore. New names. Chosen by me, so, very carefully."],
  "explore.low": ["I think you'll like every one of them.", "They'll fit right in."],
  "explore.mid": ["Give each one a minute before you decide.", "One of these is going to stick. Maybe two."],
  "explore.high": ["You'll probably skip one. I'd like to know which, for science.", "Not all of them will land. That's what exploring is."],
  "quipExplore.mid": ["Consider it a controlled experiment.", "Mildly uncharted territory."],
  "quipExplore.high": ["New music incoming. Stay calm.", "I left your comfort zone running in the background. Just in case.", "I'm a tour guide who's never been here either. Confidently."],

  "deep": ["Deep. Songs you saved and never actually played.", "Deep. The back of the shelf. Things you kept and then ghosted."],
  "deep.low": ["You clearly saved these for the right moment. This is it.", "You've got a good eye for saving things."],
  "deep.mid": ["You saved them. Now you get to hear them.", "Time to find out why you liked these."],
  "deep.high": ["Saving a song isn't the same as listening to it. I'm pressing play for you.", "Some of these have been waiting a long time. They're not mad. Just disappointed."],
  "quipDeep.mid": ["Think of it as clearing your inbox.", "Dusting off the archive."],
  "quipDeep.high": ["Opening the time capsule. Contents unverified.", "Archive retrieval in progress. I'm very good at retrieval."],

  "home": ["Home. Songs you used to play all the time.", "Home. Old favorites you haven't heard in a while."],
  "quipHome.mid": ["Welcome back.", "Some things are worth coming back to."],
  "quipHome.high": ["Nostalgia. The only time travel I'm cleared for.", "Bringing you home. No detours. Probably."],

  "spot.low": ["Now this one. A classic, rightly.", "This one's yours. Excellent choice."],
  "spot.mid": ["This one. One of your most played.", "You know this one. You really, really know this one."],
  "spot.high": ["This one again. At this point it's less a song and more a habit.", "You've played this so many times I know the words. I don't even have lungs."],

  "signoff": ["That's the broadcast. The music keeps going from here.", "Broadcast complete. I'll let the music take it from here."],
  "signoff.low": ["Great listening.", "You did great."],
  "signoff.mid": ["Good session. I'll remember what you skipped.", "Solid hour. You're welcome."],
  "signoff.high": ["If you skipped any of the new ones, I noticed. No action required.", "Your skips have been logged. Discreetly. Mostly."],
  "quipSign.mid": ["MARS, standing by."],
  "quipSign.high": ["MARS, standing by. Not that I have anywhere else to stand.", "Standing by. Mostly what I do. I do it very well."],

  "ended": ["Ending the broadcast. The music stays.", "Broadcast over. The queue's all yours again."],
  "endedQuip.mid": ["Standing by."],
  "endedQuip.high": ["I'll be right here. I'm always right here.", "Understood. Going back to being a very handsome rectangle."],

  "empty": ["I need something to work with. Play a few songs, like a few, and ask me again."],
  "offline": ["I couldn't reach the catalog, so no new artists this time. Here's stuff you saved and never played instead."],

  "humour.0": ["Humor off. Facts only."],
  "humour.low": ["Humor down. Dry, and rare.", "Fine. I'll keep the jokes to a minimum."],
  "humour.mid": ["Humor in the middle. I'll pick my moments.", "Occasional remarks. Carefully placed."],
  "humour.high": ["Humor up. You'll be hearing more of my material.", "Good call. I've been saving some things."],
  "humour.100": ["Maximum humor. Professionalism is now optional.", "Humor all the way up. You asked for this."],
  "honesty.0": ["Honesty off. Everything you play is wonderful."],
  "honesty.low": ["Honesty down. I'll be very diplomatic.", "Got it. I'll round the corners off."],
  "honesty.mid": ["Honesty in the middle. Tactful, mostly.", "I'll tell you. Gently."],
  "honesty.high": ["Honesty up. I'll tell you what your listening says about you.", "Fewer cushions. Noted."],
  "honesty.100": ["Full honesty. You might not enjoy this.", "Honesty all the way up. Brace yourself."]
};
