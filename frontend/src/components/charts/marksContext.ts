import { createContext } from 'react';

/**
 * What a dashboard card says about event marks on its graphs: on, off, or
 * nothing (null), and then the choice for the kind of graph counts. The master
 * switch still wins.
 */
export const MarksOverrideContext = createContext<boolean | null>(null);
