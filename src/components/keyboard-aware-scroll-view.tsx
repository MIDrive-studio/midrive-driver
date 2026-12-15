import { useEffect, useRef } from "react";
import { ScrollView, TextInput, type ScrollViewProps } from "react-native";
import { useKeyboardHeight } from "@/lib/use-keyboard-height";

// A ScrollView that keeps the box being typed in above the keyboard. Use it
// for every screen with a text box -- not KeyboardAvoidingView.
//
// Android draws the app edge to edge, so the screen no longer shrinks when the
// keyboard opens: a text box in the lower half of a screen ended up hidden
// behind it (Dec 2026, "throughout the app"). This adds space under the content
// as tall as the keyboard and, once the keyboard is up, scrolls whichever box
// has focus to just below the top of the screen. Same on Android and iPhone.
// Drop-in for ScrollView: every prop passes straight through. Same as the
// Fleet Manager app's KeyboardAwareScrollView.

const ROOM_ABOVE = 96;

export function KeyboardAwareScrollView({ contentContainerStyle, children, ...props }: ScrollViewProps) {
  const keyboardHeight = useKeyboardHeight();
  const scrollRef = useRef<ScrollView>(null);
  const scrollY = useRef(0);

  useEffect(() => {
    if (keyboardHeight === 0) return;
    const input = TextInput.State.currentlyFocusedInput();
    const scroller = scrollRef.current;
    const scrollerHost = scroller?.getNativeScrollRef();
    if (!input || !scroller || !scrollerHost) return;
    // Where the focused box sits on screen against where the scroll area sits,
    // so the move is the same however far the screen was already scrolled.
    input.measureInWindow((_x, inputTop) => {
      scrollerHost.measureInWindow((_sx, scrollTop) => {
        const target = scrollY.current + (inputTop - scrollTop) - ROOM_ABOVE;
        scroller.scrollTo({ y: Math.max(0, target), animated: true });
      });
    });
  }, [keyboardHeight]);

  return (
    <ScrollView
      ref={scrollRef}
      keyboardShouldPersistTaps="handled"
      {...props}
      onScroll={(e) => {
        scrollY.current = e.nativeEvent.contentOffset.y;
        props.onScroll?.(e);
      }}
      scrollEventThrottle={props.scrollEventThrottle ?? 16}
      contentContainerStyle={[contentContainerStyle, keyboardHeight > 0 && { paddingBottom: keyboardHeight + 24 }]}
    >
      {children}
    </ScrollView>
  );
}
