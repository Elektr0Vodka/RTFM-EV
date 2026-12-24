## Update 2026-12-24 (desktop buddy that keeps going)

Branch: `fix/buddy-player`.

### Desktop buddy

- The buddy no longer gets stuck. Some animations never ended, and after that it said nothing any more and could not be sent away. Every animation now has a time limit.
- Merlin, Genie, Bonzi, Wabbit and Birdie no longer vanish after some of their animations.
- It keeps moving a little while nothing happens: idle animations with pauses, and blinks for characters that can. With reduced motion set in the system it moves once after something happened and then stands still, as before.
- Its tricks are only animations that mean nothing. It no longer acts as if it sends mail or empties the trash for no reason.
- A click on the buddy after a drag or a walkthrough no longer makes it jump back to where it was.
- In a hidden browser tab, and while it stands still, no animation runs.
- Under the hood the app plays the animations itself (`BuddyPlayer`, `SpriteFigure`); `clippyjs` still supplies the characters, the speech balloon and dragging.
