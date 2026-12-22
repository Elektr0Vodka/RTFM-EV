import { useState, useEffect, useCallback, useMemo } from 'react';
import { useSettingsUnsaved } from './settingsUnsavedGuard';
import { Info } from 'lucide-react';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Button } from '../ui/button';
import { Separator } from '../ui/separator';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { toast } from '../ui/sonner';
import { cn } from '@/lib/utils';
import { api } from '../../api';
import { useT } from '../../i18n';
import { fanoutAnchor } from '../../buddy/buddyAnchors';
import { useConfirm } from '../ui/confirm-dialog';
import type { FanoutConfig, HealthStatus } from '../../types';
import { COMMUNITY_MQTT_PRESETS, detectPresetId } from './communityMqttPresets';
import { Checkbox } from '../ui/checkbox';
import {
  type CreateIntegrationDefinition,
  DEFAULT_COMMUNITY_BROKER_HOST,
  DEFAULT_COMMUNITY_BROKER_PORT,
  DEFAULT_COMMUNITY_PACKET_TOPIC_TEMPLATE,
  type DraftType,
  cloneDraftDefaults,
  fanoutDraftHasUnsavedChanges,
  getCreateIntegrationDefinition,
  getCreateIntegrationDefinitions,
  getDefaultIntegrationName,
  getDetailTypeLabel,
  getTypeLabels,
  normalizeDraftConfig,
  normalizeDraftName,
  normalizeDraftScope,
  normalizeIntegrationConfigForSave,
} from './fanout/fanoutConfig';
import { MqttPrivateConfigEditor } from './fanout/MqttPrivateConfigEditor';
import { MqttHaConfigEditor } from './fanout/MqttHaConfigEditor';
import { MqttCommunityConfigEditor } from './fanout/MqttCommunityConfigEditor';
import { AppriseConfigEditor } from './fanout/AppriseConfigEditor';
import { WebhookConfigEditor } from './fanout/WebhookConfigEditor';
import { SqsConfigEditor } from './fanout/SqsConfigEditor';
import { MapUploadConfigEditor } from './fanout/MapUploadConfigEditor';
import { ObserverPollConfigEditor } from './fanout/ObserverPollConfigEditor';
import { CreateIntegrationDialog } from './fanout/CreateIntegrationDialog';
import {
  formatAppriseTargets,
  formatBrokerSummary,
  formatObserverPollTopics,
  formatPrivateTopicSummary,
  formatSqsQueueSummary,
  getStatusColor,
  getStatusLabel,
} from './fanout/fanoutSummary';

export function SettingsFanoutSection({
  health,
  onHealthRefresh,
  className,
}: {
  health: HealthStatus | null;
  onHealthRefresh?: () => Promise<void>;
  className?: string;
}) {
  const t = useT();
  const confirm = useConfirm();
  const [configs, setConfigs] = useState<FanoutConfig[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftType, setDraftType] = useState<DraftType | null>(null);
  const [editConfig, setEditConfig] = useState<Record<string, unknown>>({});
  const [editScope, setEditScope] = useState<Record<string, unknown>>({});
  const [editName, setEditName] = useState('');
  const [inlineEditingId, setInlineEditingId] = useState<string | null>(null);
  const [inlineEditName, setInlineEditName] = useState('');
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [selectedCreateType, setSelectedCreateType] = useState<DraftType | null>(null);
  const [errorDialogState, setErrorDialogState] = useState<{
    integrationName: string;
    error: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadConfigs = useCallback(async () => {
    try {
      const data = await api.getFanoutConfigs();
      setConfigs(data);
    } catch (err) {
      console.error('Failed to load fanout configs:', err);
    }
  }, []);

  useEffect(() => {
    loadConfigs();
  }, [loadConfigs]);

  const typeLabels = useMemo(() => getTypeLabels(t), [t]);
  const createIntegrationDefinitions = useMemo(() => getCreateIntegrationDefinitions(t), [t]);
  const definitionsByValue = useMemo(
    () =>
      Object.fromEntries(
        createIntegrationDefinitions.map((definition) => [definition.value, definition])
      ) as Record<DraftType, CreateIntegrationDefinition>,
    [createIntegrationDefinitions]
  );

  const availableCreateOptions = createIntegrationDefinitions;

  useEffect(() => {
    if (!createDialogOpen) return;
    if (availableCreateOptions.length === 0) {
      setSelectedCreateType(null);
      return;
    }
    if (
      selectedCreateType &&
      availableCreateOptions.some((option) => option.value === selectedCreateType)
    ) {
      return;
    }
    setSelectedCreateType(availableCreateOptions[0].value);
  }, [createDialogOpen, availableCreateOptions, selectedCreateType]);

  const handleToggleEnabled = async (cfg: FanoutConfig) => {
    try {
      await api.updateFanoutConfig(cfg.id, { enabled: !cfg.enabled });
      await loadConfigs();
      if (onHealthRefresh) await onHealthRefresh();
      toast.success(
        cfg.enabled
          ? t('settings_fanout_toast_integration_disabled')
          : t('settings_fanout_toast_integration_enabled')
      );
    } catch (err) {
      toast.error(t('settings_fanout_toast_failed_to_update'), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleEdit = (cfg: FanoutConfig) => {
    setCreateDialogOpen(false);
    setInlineEditingId(null);
    setInlineEditName('');
    setDraftType(null);
    setEditingId(cfg.id);
    setEditConfig(cfg.config);
    setEditScope(cfg.scope);
    setEditName(cfg.name);
  };

  const handleStartInlineEdit = (cfg: FanoutConfig) => {
    setCreateDialogOpen(false);
    setInlineEditingId(cfg.id);
    setInlineEditName(cfg.name);
  };

  const handleCancelInlineEdit = () => {
    setInlineEditingId(null);
    setInlineEditName('');
  };

  // Unsaved edits in the editor, for the guard when leaving the section.
  const editorDirty =
    draftType !== null ||
    fanoutDraftHasUnsavedChanges(
      editingId ? (configs.find((c) => c.id === editingId) ?? null) : null,
      { name: editName, config: editConfig, scope: editScope }
    );
  useSettingsUnsaved('fanout-editor', editorDirty);

  const handleBackToList = async () => {
    const shouldConfirm =
      draftType !== null ||
      fanoutDraftHasUnsavedChanges(
        editingId ? (configs.find((c) => c.id === editingId) ?? null) : null,
        {
          name: editName,
          config: editConfig,
          scope: editScope,
        }
      );
    if (
      shouldConfirm &&
      !(await confirm({
        description: t('settings_fanout_confirm_leave_without_saving'),
        destructive: true,
      }))
    )
      return;
    setEditingId(null);
    setDraftType(null);
  };

  const handleInlineNameSave = async (cfg: FanoutConfig) => {
    const nextName = inlineEditName.trim();
    if (inlineEditingId !== cfg.id) return;
    if (!nextName) {
      toast.error(t('settings_fanout_toast_name_cannot_be_empty'));
      handleCancelInlineEdit();
      return;
    }
    if (nextName === cfg.name) {
      handleCancelInlineEdit();
      return;
    }
    try {
      await api.updateFanoutConfig(cfg.id, { name: nextName });
      if (editingId === cfg.id) {
        setEditName(nextName);
      }
      await loadConfigs();
      toast.success(t('settings_fanout_toast_name_updated'));
    } catch (err) {
      toast.error(t('settings_fanout_toast_failed_to_update_name'), {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      handleCancelInlineEdit();
    }
  };

  const handleSave = async (enabled?: boolean) => {
    const currentDraftType = draftType;
    const currentEditingId = editingId;
    if (!currentEditingId && !currentDraftType) return;
    // MeshRank (topic_style MESHRANK) has no default packet topic - the broker
    // assigns one per account, so it must be provided before saving.
    const activeCommunityPreset = COMMUNITY_MQTT_PRESETS.find(
      (p) => p.id === detectPresetId(editConfig)
    );
    if (
      activeCommunityPreset?.requiresTopicTemplate &&
      !String(editConfig.topic_template ?? '').trim()
    ) {
      toast.error(t('settings_fanout_meshrank_topic_required'));
      return;
    }
    setBusy(true);
    try {
      if (currentDraftType) {
        const recipe = getCreateIntegrationDefinition(currentDraftType, definitionsByValue);
        await api.createFanoutConfig({
          type: recipe.savedType,
          name: normalizeDraftName(
            currentDraftType,
            editName.trim(),
            configs,
            definitionsByValue,
            typeLabels
          ),
          config: normalizeDraftConfig(currentDraftType, editConfig, definitionsByValue),
          scope: normalizeDraftScope(currentDraftType, editScope, definitionsByValue),
          enabled: enabled ?? true,
        });
      } else {
        if (!currentEditingId) {
          throw new Error(t('settings_fanout_error_missing_config_id'));
        }
        const editingType = configs.find((cfg) => cfg.id === currentEditingId)?.type ?? '';
        const update: Record<string, unknown> = {
          name: editName,
          config: normalizeIntegrationConfigForSave(editingType, editConfig),
          scope: editScope,
        };
        if (enabled !== undefined) update.enabled = enabled;
        await api.updateFanoutConfig(currentEditingId, update);
      }
      setDraftType(null);
      setEditingId(null);
      await loadConfigs();
      if (onHealthRefresh) {
        try {
          await onHealthRefresh();
        } catch (err) {
          console.error('Failed to refresh health after saving fanout config:', err);
        }
      }
      toast.success(
        enabled
          ? t('settings_fanout_toast_integration_saved_and_enabled')
          : t('settings_fanout_toast_integration_saved')
      );
    } catch (err) {
      toast.error(t('settings_fanout_toast_failed_to_save'), {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    const cfg = configs.find((c) => c.id === id);
    const ok = await confirm({
      description: t('settings_fanout_confirm_delete_integration', { name: cfg?.name ?? '' }),
      confirmLabel: t('common_delete'),
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.deleteFanoutConfig(id);
      if (editingId === id) setEditingId(null);
      await loadConfigs();
      if (onHealthRefresh) await onHealthRefresh();
      toast.success(t('settings_fanout_toast_integration_deleted'));
    } catch (err) {
      toast.error(t('settings_fanout_toast_failed_to_delete'), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleAddCreate = (type: DraftType) => {
    const definition = getCreateIntegrationDefinition(type, definitionsByValue);
    const defaults = cloneDraftDefaults(type, definitionsByValue);
    setCreateDialogOpen(false);
    setEditingId(null);
    setDraftType(type);
    setEditName(
      definition.nameMode === 'fixed'
        ? definition.defaultName
        : getDefaultIntegrationName(definition.savedType, configs, typeLabels)
    );
    setEditConfig(defaults.config);
    setEditScope(defaults.scope);
  };

  const editingConfig = editingId ? configs.find((c) => c.id === editingId) : null;
  const detailType = draftType ?? editingConfig?.type ?? null;
  const isDraft = draftType !== null;
  const configGroups = Object.entries(typeLabels)
    .map(([type, label]) => ({
      type,
      label,
      configs: configs
        .filter((cfg) => cfg.type === type)
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
    }))
    .filter((group) => group.configs.length > 0);

  // Detail view
  if (detailType) {
    return (
      <div className={cn('w-full space-y-4', className)}>
        <Button
          variant="outline"
          size="sm"
          type="button"
          className="border-warning/50 bg-warning/10 text-warning hover:bg-warning/20 font-normal"
          onClick={handleBackToList}
        >
          {t('settings_fanout_back_to_list')}
        </Button>

        <div className="space-y-2">
          <Label htmlFor="fanout-edit-name">{t('common_name')}</Label>
          <Input
            id="fanout-edit-name"
            type="text"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
          />
        </div>

        <div className="text-xs text-muted-foreground">
          {t('settings_fanout_type_prefix', {
            type: getDetailTypeLabel(detailType, definitionsByValue, typeLabels),
          })}
        </div>

        <Separator />

        {detailType === 'mqtt_private' && (
          <MqttPrivateConfigEditor
            config={editConfig}
            scope={editScope}
            onChange={setEditConfig}
            onScopeChange={setEditScope}
          />
        )}

        {detailType === 'mqtt_ha' && (
          <MqttHaConfigEditor
            config={editConfig}
            scope={editScope}
            onChange={setEditConfig}
            onScopeChange={setEditScope}
          />
        )}

        {detailType === 'mqtt_community' && (
          <MqttCommunityConfigEditor config={editConfig} onChange={setEditConfig} />
        )}

        {detailType === 'apprise' && (
          <AppriseConfigEditor
            config={editConfig}
            scope={editScope}
            onChange={setEditConfig}
            onScopeChange={setEditScope}
          />
        )}

        {detailType === 'webhook' && (
          <WebhookConfigEditor
            config={editConfig}
            scope={editScope}
            onChange={setEditConfig}
            onScopeChange={setEditScope}
          />
        )}

        {detailType === 'sqs' && (
          <SqsConfigEditor
            config={editConfig}
            scope={editScope}
            onChange={setEditConfig}
            onScopeChange={setEditScope}
          />
        )}

        {detailType === 'map_upload' && (
          <MapUploadConfigEditor config={editConfig} onChange={setEditConfig} />
        )}

        {detailType === 'observer_poll' && (
          <ObserverPollConfigEditor config={editConfig} onChange={setEditConfig} />
        )}

        <Separator />

        <div className="flex gap-2">
          <Button
            onClick={() => handleSave(true)}
            disabled={busy}
            className="flex-1 bg-status-connected hover:bg-status-connected/90 text-primary-foreground"
          >
            {busy ? t('settings_fanout_saving') : t('settings_fanout_save_as_enabled')}
          </Button>
          <Button
            variant="secondary"
            onClick={() => handleSave(false)}
            disabled={busy}
            className="flex-1"
          >
            {busy ? t('settings_fanout_saving') : t('settings_fanout_save_as_disabled')}
          </Button>
          {!isDraft && editingConfig && (
            <Button variant="destructive" onClick={() => handleDelete(editingConfig.id)}>
              {t('common_delete')}
            </Button>
          )}
        </div>
      </div>
    );
  }

  // List view
  return (
    <div className={cn('w-full space-y-4', className)}>
      <div className="rounded-md border border-warning/50 bg-warning/10 px-4 py-3 text-sm text-warning">
        {t('settings_fanout_experimental_beta_notice')}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => setCreateDialogOpen(true)}>
          {t('settings_fanout_add_integration_button')}
        </Button>
      </div>

      <CreateIntegrationDialog
        open={createDialogOpen}
        options={availableCreateOptions}
        selectedType={selectedCreateType}
        onOpenChange={setCreateDialogOpen}
        onSelect={setSelectedCreateType}
        onCreate={() => {
          if (selectedCreateType) {
            handleAddCreate(selectedCreateType);
          }
        }}
      />

      <Dialog
        open={errorDialogState !== null}
        onOpenChange={(open) => {
          if (!open) {
            setErrorDialogState(null);
          }
        }}
      >
        <DialogContent size="sm">
          <DialogHeader className="border-b border-border px-5 py-4">
            <DialogTitle>
              {errorDialogState
                ? t('settings_fanout_integration_error_title', {
                    name: errorDialogState.integrationName,
                  })
                : t('settings_fanout_integration_error_default_title')}
            </DialogTitle>
            <DialogDescription>{t('settings_fanout_error_dialog_desc')}</DialogDescription>
          </DialogHeader>
          <div className="px-5 py-4 text-sm text-muted-foreground">
            <p className="whitespace-pre-wrap wrap-break-word font-mono text-foreground">
              {errorDialogState?.error}
            </p>
          </div>
        </DialogContent>
      </Dialog>

      {configGroups.length > 0 && (
        <div className="columns-1 gap-4 md:columns-2">
          {configGroups.map((group) => (
            <section
              key={group.type}
              data-buddy-anchor={fanoutAnchor(group.type)}
              className="mb-4 inline-block w-full break-inside-avoid space-y-2"
              aria-label={t('settings_fanout_group_integrations_aria', { label: group.label })}
            >
              <div className="px-1 text-sm font-medium text-muted-foreground">{group.label}</div>
              <div className="space-y-2">
                {group.configs.map((cfg) => {
                  const statusEntry = health?.fanout_statuses?.[cfg.id];
                  const status = cfg.enabled ? statusEntry?.status : undefined;
                  const lastError = cfg.enabled ? statusEntry?.last_error : null;
                  const communityConfig = cfg.config as Record<string, unknown>;
                  return (
                    <div
                      key={cfg.id}
                      role="group"
                      aria-label={t('settings_fanout_integration_group_aria', { name: cfg.name })}
                      className="border border-input rounded-md overflow-hidden"
                    >
                      <div className="flex items-center gap-2 px-3 py-2 bg-muted/50">
                        <label
                          className="flex items-center cursor-pointer"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Checkbox
                            checked={cfg.enabled}
                            onCheckedChange={() => handleToggleEnabled(cfg)}

                            aria-label={t('settings_fanout_enable_item_aria', { name: cfg.name })}
                          />
                        </label>

                        <div className="flex-1 min-w-0">
                          {inlineEditingId === cfg.id ? (
                            <Input
                              value={inlineEditName}
                              autoFocus
                              onChange={(e) => setInlineEditName(e.target.value)}
                              onFocus={(e) => e.currentTarget.select()}
                              onBlur={() => void handleInlineNameSave(cfg)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  e.currentTarget.blur();
                                }
                                if (e.key === 'Escape') {
                                  e.preventDefault();
                                  handleCancelInlineEdit();
                                }
                              }}
                              aria-label={t('settings_fanout_edit_name_for_aria', {
                                name: cfg.name,
                              })}
                              className="h-8"
                            />
                          ) : (
                            <button
                              type="button"
                              className="block max-w-full cursor-text truncate text-left text-sm font-medium hover:text-foreground/80"
                              onClick={() => handleStartInlineEdit(cfg)}
                            >
                              {cfg.name}
                            </button>
                          )}
                        </div>

                        <div
                          className={cn(
                            'w-2 h-2 rounded-full transition-colors',
                            getStatusColor(status, cfg.enabled)
                          )}
                          title={
                            cfg.enabled
                              ? getStatusLabel(status, cfg.type, t)
                              : t('settings_fanout_status_disabled')
                          }
                          aria-hidden="true"
                        />
                        <span className="text-xs text-muted-foreground">
                          {cfg.enabled
                            ? getStatusLabel(status, cfg.type, t)
                            : t('settings_fanout_status_disabled')}
                        </span>

                        {lastError && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-6 w-6 px-0"
                            onClick={() =>
                              setErrorDialogState({
                                integrationName: cfg.name,
                                error: lastError,
                              })
                            }
                            aria-label={t('settings_fanout_view_error_details_aria', {
                              name: cfg.name,
                            })}
                            title={t('settings_fanout_view_latest_error_title')}
                          >
                            <Info className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        )}

                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-xs"
                          onClick={() => handleEdit(cfg)}
                        >
                          {t('settings_fanout_edit_button')}
                        </Button>
                      </div>

                      {cfg.type === 'mqtt_community' && (
                        <div className="space-y-1 border-t border-input px-3 py-2 text-xs text-muted-foreground">
                          <div>
                            {t('settings_fanout_broker_label')}{' '}
                            {formatBrokerSummary(communityConfig, {
                              host: DEFAULT_COMMUNITY_BROKER_HOST,
                              port: DEFAULT_COMMUNITY_BROKER_PORT,
                            })}
                          </div>
                          <div className="break-all">
                            {t('settings_fanout_topic_label')}{' '}
                            <code>
                              {(communityConfig.topic_template as string) ||
                                DEFAULT_COMMUNITY_PACKET_TOPIC_TEMPLATE}
                            </code>
                          </div>
                        </div>
                      )}

                      {cfg.type === 'mqtt_private' && (
                        <div className="space-y-1 border-t border-input px-3 py-2 text-xs text-muted-foreground">
                          <div>
                            {t('settings_fanout_broker_label')}{' '}
                            {formatBrokerSummary(cfg.config as Record<string, unknown>, {
                              host: '',
                              port: 1883,
                            })}
                          </div>
                          <div className="break-all">
                            {t('settings_fanout_topics_label')}{' '}
                            <code>
                              {formatPrivateTopicSummary(cfg.config as Record<string, unknown>)}
                            </code>
                          </div>
                        </div>
                      )}

                      {cfg.type === 'observer_poll' && (
                        <div className="space-y-1 border-t border-input px-3 py-2 text-xs text-muted-foreground">
                          <div>
                            {t('settings_fanout_broker_label')}{' '}
                            {formatBrokerSummary(cfg.config as Record<string, unknown>, {
                              host: '',
                              port: 1883,
                            })}
                          </div>
                          <div className="break-all">
                            {t('settings_fanout_topics_label')}{' '}
                            <code>
                              {formatObserverPollTopics(cfg.config as Record<string, unknown>)}
                            </code>
                          </div>
                        </div>
                      )}

                      {cfg.type === 'webhook' && (
                        <div className="space-y-1 border-t border-input px-3 py-2 text-xs text-muted-foreground">
                          <div className="break-all">
                            {t('settings_fanout_url_summary_label')}{' '}
                            <code>
                              {((cfg.config as Record<string, unknown>).url as string) ||
                                t('settings_fanout_not_set')}
                            </code>
                          </div>
                        </div>
                      )}

                      {cfg.type === 'apprise' && (
                        <div className="space-y-1 border-t border-input px-3 py-2 text-xs text-muted-foreground">
                          <div className="break-all">
                            {t('settings_fanout_targets_label')}{' '}
                            <code>
                              {formatAppriseTargets(
                                (cfg.config as Record<string, unknown>).urls as string | undefined,
                                t
                              )}
                            </code>
                          </div>
                        </div>
                      )}

                      {cfg.type === 'sqs' && (
                        <div className="space-y-1 border-t border-input px-3 py-2 text-xs text-muted-foreground">
                          <div className="break-all">
                            {t('settings_fanout_queue_label')}{' '}
                            <code>
                              {formatSqsQueueSummary(cfg.config as Record<string, unknown>, t)}
                            </code>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
