import { useCallback } from "react";
import { useFocusEffect } from "expo-router";
import * as ScreenOrientation from "expo-screen-orientation";

// The app is upright everywhere except the van camera.
//
// The camera is sideways because a van is: a landscape frame fits a van
// photographed from the side or a corner, where an upright one leaves most of
// the picture as sky and tarmac. app.json allows every orientation so that this
// screen can turn, and everything else is held upright from the moment the app
// starts (holdUpright in the root layout).

/** Locks the app upright. Called once from the root layout. */
export function holdUpright(): void {
  ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => undefined);
}

/**
 * Turns the screen sideways while it is in front of the user -- either way
 * round, whichever they are holding -- and back upright when it is left or
 * covered by another screen. On focus rather than mount: a screen pushed on top
 * of the camera (the review of photos taken so far) must be upright.
 */
export function useLandscapeWhileFocused(): void {
  useFocusEffect(
    useCallback(() => {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => undefined);
      return () => holdUpright();
    }, [])
  );
}
