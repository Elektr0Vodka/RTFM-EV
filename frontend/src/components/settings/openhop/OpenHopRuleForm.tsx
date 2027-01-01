import { useState } from 'react';
import type {
  OpenHopAction,
  OpenHopCondition,
  OpenHopRule,
  PolicyThrottleKey,
} from '../../../types';
import { useT } from '../../../i18n';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Checkbox } from '../../ui/checkbox';
import {
  EMPTY_CONDITION,
  OPENHOP_ACTIONS,
  OpenHopConditionList,
  fromConditionGroup,
  toConditionGroup,
  type ConditionGroup,
  type ConditionVocabulary,
  type MatchLogic,
} from './OpenHopConditionBuilder';
import { Select } from '../../ui/select';
import { useSettingsUnsaved } from '../settingsUnsavedGuard';

interface PolicyObjects {
  channel_hash_groups: Record<string, string[]>;
  pubkey_groups: Record<string, string[]>;
}

interface Props {
  rule: OpenHopRule;
  objects: PolicyObjects;
  onSave: (r: OpenHopRule) => void;
  onCancel: () => void;
  vocabulary?: ConditionVocabulary;
  /** Rule names that start with this belong to RichGuard and cannot be saved here. */
  reservedPrefix?: string;
}

const THROTTLE_KEYS: readonly PolicyThrottleKey[] = ['rule', 'sender', 'channel', 'path_first'];

function parseGate(raw: string, min: number, max: number): number | undefined {
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

/** Build `then` without empty gates so the stored document stays minimal. */
function buildThen(
  action: OpenHopAction,
  prob: number | undefined,
  throttle: number | undefined,
  key: PolicyThrottleKey
): OpenHopRule['then'] {
  const then: OpenHopRule['then'] = { action };
  if (prob !== undefined) then.prob = prob;
  if (throttle !== undefined) {
    then.throttle_seconds = throttle;
    if (key !== 'rule') then.throttle_key = key;
  }
  return then;
}

/** The rule's conditions as an editable list; a rule without conditions starts with one row. */
function initialGroup(c: OpenHopCondition): ConditionGroup {
  const group = toConditionGroup(c);
  return group.items.length > 0 ? group : { ...group, items: [EMPTY_CONDITION] };
}

export function OpenHopRuleForm({
  rule,
  objects,
  onSave,
  onCancel,
  vocabulary,
  reservedPrefix,
}: Props) {
  const t = useT();
  const [draft, setDraft] = useState<OpenHopRule>(rule);
  const [prob, setProb] = useState<string>(rule.then.prob != null ? String(rule.then.prob) : '');
  const [throttle, setThrottle] = useState<string>(
    rule.then.throttle_seconds != null ? String(rule.then.throttle_seconds) : ''
  );
  const [throttleKey, setThrottleKey] = useState<PolicyThrottleKey>(
    rule.then.throttle_key ?? 'rule'
  );
  const [group, setGroup] = useState<ConditionGroup>(() => initialGroup(rule.if));
  const gates = vocabulary?.ruleGates === true;
  const nameReserved = reservedPrefix !== undefined && draft.name.startsWith(reservedPrefix);
  const snapshot = JSON.stringify([draft, prob, throttle, throttleKey, group]);
  const [openedSnapshot] = useState(snapshot);
  useSettingsUnsaved('openhop-rule', snapshot !== openedSnapshot);

  return (
    <div className="space-y-3 rounded border border-input p-3">
      <div className="space-y-1">
        <Label htmlFor="oh-rule-name">{t('openhop_rule_name')}</Label>
        <Input
          id="oh-rule-name"
          value={draft.name}
          aria-invalid={nameReserved || undefined}
          aria-describedby={nameReserved ? 'oh-rule-name-reserved' : undefined}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        />
        {nameReserved && (
          <p id="oh-rule-name-reserved" role="alert" className="text-xs text-destructive">
            {t('openhop_rule_name_reserved', { prefix: reservedPrefix })}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        <Checkbox
          id="oh-rule-enabled"
          checked={draft.enabled}
          onCheckedChange={(c) => setDraft({ ...draft, enabled: c === true })}
        />
        <Label htmlFor="oh-rule-enabled">{t('openhop_rule_enabled')}</Label>
      </div>
      <div className="flex flex-wrap gap-4">
        <div className="space-y-1">
          <Label htmlFor="oh-rule-action">{t('openhop_rule_action')}</Label>
          <Select
            fieldSize="xs"
            id="oh-rule-action"
            className="text-sm w-auto"
            value={draft.then.action}
            onChange={(e) =>
              setDraft({
                ...draft,
                then: { ...draft.then, action: e.target.value as OpenHopAction },
              })
            }
          >
            {OPENHOP_ACTIONS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="oh-rule-logic">{t('openhop_rule_match_logic')}</Label>
          <Select
            fieldSize="xs"
            id="oh-rule-logic"
            className="text-sm w-auto"
            value={group.logic}
            onChange={(e) => setGroup({ ...group, logic: e.target.value as MatchLogic })}
          >
            <option value="all">{t('openhop_rule_match_all')}</option>
            <option value="any">{t('openhop_rule_match_any')}</option>
          </Select>
        </div>
      </div>
      <OpenHopConditionList
        items={group.items}
        objects={objects}
        vocabulary={vocabulary}
        onChange={(items) => setGroup({ ...group, items })}
      />
      {gates && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="oh-rule-prob">{t('openhop_rule_prob')}</Label>
            <Input
              id="oh-rule-prob"
              type="number"
              min={1}
              max={100}
              placeholder="100"
              value={prob}
              onChange={(e) => setProb(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{t('openhop_rule_prob_hint')}</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="oh-rule-throttle">{t('openhop_rule_throttle')}</Label>
            <Input
              id="oh-rule-throttle"
              type="number"
              min={1}
              max={65535}
              value={throttle}
              onChange={(e) => setThrottle(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{t('openhop_rule_throttle_hint')}</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="oh-rule-throttle-key">{t('openhop_rule_throttle_key')}</Label>
            <Select
              fieldSize="xs"
              id="oh-rule-throttle-key"
              className="text-sm w-auto"
              value={throttleKey}
              disabled={throttle.trim() === ''}
              onChange={(e) => setThrottleKey(e.target.value as PolicyThrottleKey)}
            >
              {THROTTLE_KEYS.map((k) => (
                <option key={k} value={k}>
                  {t(`openhop_rule_throttle_key_${k}`)}
                </option>
              ))}
            </Select>
          </div>
        </div>
      )}
      <div className="flex gap-2">
        <Button
          type="button"
          disabled={nameReserved}
          onClick={() =>
            onSave({
              ...draft,
              if: fromConditionGroup(group),
              then: gates
                ? buildThen(
                    draft.then.action,
                    parseGate(prob, 1, 100),
                    parseGate(throttle, 1, 65535),
                    throttleKey
                  )
                : draft.then,
            })
          }
        >
          {t('openhop_rule_save')}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t('common_cancel')}
        </Button>
      </div>
    </div>
  );
}
