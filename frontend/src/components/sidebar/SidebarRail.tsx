import type { ReactNode } from 'react';

import { BUDDY_ANCHORS } from '../../buddy/buddyAnchors';
import type { SidebarToolKey } from '../../navigation/pageRegistry';
import type { QuickConversationLists } from '../../utils/quickConversations';
import type { RailToolsMode } from '../../utils/railToolsPreference';
import { cn } from '@/lib/utils';
import { RailConversations } from './RailConversations';
import { RailToolGroups, type RailToolGroup } from './RailToolGroups';
import { ToolIcons, type ToolRowShared } from './ToolRows';

interface SidebarRailProps {
  /** Null when the shell's head carries it. */
  railToggle: ReactNode;
  /** The "Chats" entry, when the chat list column hides on tool pages. */
  chatsEntry: ReactNode;
  toolsMode: RailToolsMode;
  /** Memoised by the sidebar: RailToolGroups is a memo boundary. */
  toolGroups: RailToolGroup[];
  toolRow: ToolRowShared;
  /** Favorite menu entries, above the favorite chats. */
  favoriteTools: readonly SidebarToolKey[];
  /** Chats of the rail; null while the chat list column carries them. */
  chats: QuickConversationLists | null;
  /** "Blocked (n)", when there is a blocked contact. */
  blockedEntry?: ReactNode;
}

/** The collapsed sidebar: tool icons, then favorite tools, favorite and recent chats. */
export function SidebarRail({
  railToggle,
  chatsEntry,
  toolsMode,
  toolGroups,
  toolRow,
  favoriteTools,
  chats,
  blockedEntry,
}: SidebarRailProps) {
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {railToggle && (
        <div className="shrink-0 border-b border-border py-2 flex justify-center">{railToggle}</div>
      )}
      {/* Tools and chats share the height: each scrolls on its own and
          neither shrinks below a few rows. The short list of group icons
          stays whole for longer: it leaves 8rem for this button and a few
          chats. */}
      <div
        className={cn(
          'min-h-20 overflow-y-auto overflow-x-hidden flex flex-col items-stretch py-1',
          (chats || favoriteTools.length > 0) && toolsMode === 'groups'
            ? 'flex-none max-h-[calc(100%-8rem)]'
            : 'flex-[0_1_auto]'
        )}
        data-buddy-anchor={BUDDY_ANCHORS.sidebarTools}
      >
        {chatsEntry && (
          <>
            {chatsEntry}
            <div className="mx-2 my-1 border-t border-border" aria-hidden="true" />
          </>
        )}
        {toolsMode === 'groups' ? (
          <RailToolGroups
            groups={toolGroups}
            activeConversation={toolRow.activeConversation}
            onSelect={toolRow.onSelect}
            finderOpen={toolRow.showCracker}
            finderRunning={toolRow.crackerRunning}
            onToggleFinder={toolRow.onToggleCracker}
          />
        ) : (
          <ToolIcons groups={toolGroups} shared={toolRow} />
        )}
        {blockedEntry && (
          <>
            <div className="mx-2 my-1 border-t border-border" aria-hidden="true" />
            {blockedEntry}
          </>
        )}
      </div>
      {(chats || favoriteTools.length > 0) && (
        <RailConversations
          lists={chats}
          tools={favoriteTools}
          finderOpen={toolRow.showCracker}
          finderRunning={toolRow.crackerRunning}
          onToggleFinder={toolRow.onToggleCracker}
          activeConversation={toolRow.activeConversation}
          onSelect={toolRow.onSelect}
        />
      )}
    </div>
  );
}
