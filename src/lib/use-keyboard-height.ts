import { useEffect, useState } from "react";
import { Keyboard, Platform } from "react-native";

// How tall the on-screen keyboard is right now (0 when it's closed).
//
// Android draws the app edge to edge, so the window no longer shrinks when the
// keyboard opens and a text box low on the screen ends up underneath it --
// which KeyboardAvoidingView, relying on that shrink, did nothing about. Same
// fix as the Fleet Manager app's useKeyboardHeight.
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const show = Keyboard.addListener(showEvent, (e) => setHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener(hideEvent, () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  return height;
}
