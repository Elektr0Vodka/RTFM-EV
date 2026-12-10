// Stands in for the confirm dialog in tests that only care about the answer:
//   vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));
//   confirmMock.mockReset().mockResolvedValue(true);
// The dialog itself is covered by confirmDialog.test.tsx.
import { vi } from 'vitest';

import type { ConfirmOptions } from '../components/ui/confirm-dialog';

export const confirmMock = vi.fn<(options: ConfirmOptions) => Promise<boolean>>();

export const useConfirm = () => confirmMock;
