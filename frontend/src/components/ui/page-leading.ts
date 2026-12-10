import { createContext, type ReactNode } from 'react';

/**
 * A control the shell puts before every page title that has no Back button of
 * its own: on phones that is "Switch chat", the way back out of a tool page.
 */
export const PageLeadingContext = createContext<ReactNode>(null);
