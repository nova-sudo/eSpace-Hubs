"use client";

import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { Button, IconButton, Input, Label, Select } from "@/components/ui";
import { MAX_ENVIRONMENTS, environmentGap, mixesBranches } from "@/features/goal-specs";
import { useEnvironmentOptions } from "@/features/integrations";

const PROVIDERS = [
  ["github", "GitHub environment"],
  ["github_actions", "GitHub Actions workflow"],
  ["gitlab", "GitLab"],
  ["jenkins", "Jenkins"],
];

const isGithub = (provider) => provider === "github" || provider === "github_actions";

const TYPE_IT = "__type__";

/**
 * A dropdown when the options are known, otherwise free text. The dropdown
 * always offers typing too: an environment can live in a repo the person has
 * never merged to, which no list of theirs would show.
 */
function PickOrType({ label, value, options, placeholder, typeHint, onChange }) {
  const [typing, setTyping] = useState(false);
  const known = value && !options.some((o) => o.value === value) ? [{ value, label: value }, ...options] : options;
  return options.length > 0 && !typing ? (
    <Select
      size="sm"
      value={value || ""}
      onChange={(e) => (e.target.value === TYPE_IT ? setTyping(true) : onChange(e.target.value))}
      aria-label={label}
    >
      <option value="">{placeholder}</option>
      {known.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
      <option value={TYPE_IT}>Type another…</option>
    </Select>
  ) : (
    // Saved on leaving the field: each repo name is looked up, half-typed ones
    // would all come back "not found".
    <Input
      key={value || ""}
      defaultValue={value || ""}
      onBlur={(e) => e.target.value !== (value || "") && onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      placeholder={typeHint || placeholder}
      aria-label={label}
      className="h-9 min-w-0 max-w-[220px]"
    />
  );
}

function EnvironmentRow({ env, index, repoOptions, jobOptions, onChange, onRemove }) {
  const { workflows, environments, noneFound } = useEnvironmentOptions(env);
  const set = (key) => (value) => onChange({ ...env, [key]: value });
  const asOptions = (list) => list.map((v) => ({ value: v, label: v }));
  const gap = environmentGap(env);

  return (
    <div className="flex flex-col gap-2 rounded-[var(--radius-md)] bg-card px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          size="sm"
          value={env.provider}
          onChange={(e) =>
            onChange({
              provider: e.target.value,
              ...(env.repo && isGithub(env.provider) && isGithub(e.target.value) ? { repo: env.repo } : {}),
              ...(env.runbook ? { runbook: env.runbook } : {}),
            })
          }
          aria-label={`Environment ${index + 1} runs on`}
        >
          {PROVIDERS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        {env.provider === "jenkins" ? (
          <PickOrType label="Jenkins job" value={env.job} options={asOptions(jobOptions)} placeholder="Pick a job" typeHint="Job name" onChange={set("job")} />
        ) : (
          <>
            <PickOrType
              label="Repo"
              value={env.repo}
              options={asOptions(repoOptions)}
              placeholder="Pick a repo"
              typeHint={env.provider === "gitlab" ? "group/project" : "owner/name"}
              // Another repo has other workflows and environments.
              onChange={(repo) => onChange({ ...env, repo, workflow: "", environment: "" })}
            />
            {env.provider === "github_actions" ? (
              <PickOrType
                label="Deploy workflow"
                value={env.workflow}
                options={workflows.map((w) => ({ value: w.file, label: w.name || w.file }))}
                placeholder="Pick the deploy workflow"
                typeHint="Workflow file, e.g. deploy.yml"
                onChange={set("workflow")}
              />
            ) : (
              <PickOrType
                label={env.provider === "github" ? "GitHub environment" : "GitLab environment"}
                value={env.environment}
                options={environments.map((e) => ({ value: e.name, label: e.idle ? `${e.name} (no recent deploys)` : e.name }))}
                placeholder="Pick an environment"
                typeHint="Environment name"
                onChange={set("environment")}
              />
            )}
            {env.provider !== "github" ? (
              <Input
                value={env.branch || ""}
                onChange={(e) => set("branch")(e.target.value)}
                placeholder="Branch, e.g. dev"
                aria-label="Branch"
                className="h-9 w-40 min-w-0"
              />
            ) : null}
          </>
        )}
        <IconButton label={`Remove environment ${index + 1}`} size="sm" className="ml-auto" onClick={onRemove}>
          <X size={12} />
        </IconButton>
      </div>
      <Input
        value={env.runbook || ""}
        onChange={(e) => set("runbook")(e.target.value)}
        placeholder="Link to the runbook file on GitHub or GitLab (optional)"
        aria-label="Runbook link"
        className="h-9"
      />
      {noneFound && isGithub(env.provider) ? (
        <p className="text-[12px] text-muted-fg">
          {env.provider === "github"
            ? "This repo has no GitHub environments. If a workflow deploys it, choose GitHub Actions workflow."
            : "This repo has no workflows. If Vercel or another host deploys it, choose GitHub environment."}
        </p>
      ) : null}
      {mixesBranches(env) ? (
        <p className="text-[12px] text-muted-fg">
          Preview holds every branch&apos;s deploys together, so its restore time is shown but never graded as a pass.
        </p>
      ) : null}
      {gap ? <p className="text-[12px] text-muted-fg">Still to do: {gap}.</p> : null}
    </div>
  );
}

/**
 * The one-time setup for RESTORE_TIME: which of a person's repos, branches and
 * deploy jobs are dev environments. Edits a draft `source`; the validator says
 * what is missing when it is saved.
 */
export function EnvironmentsEditor({ source, repoOptions, jobOptions, onChange }) {
  const list = useMemo(() => (Array.isArray(source?.environments) ? source.environments : []), [source]);
  const save = (environments) => onChange({ ...source, environments });

  return (
    <div className="flex flex-col gap-2 rounded-[var(--radius-lg)] bg-card-alt px-3.5 py-3">
      <Label>Dev environments</Label>
      {list.length === 0 ? (
        <p className="text-[12.5px] leading-[1.45] text-muted-fg">
          Add each environment you look after. Its deploys are read from then on.
        </p>
      ) : null}
      {list.map((env, i) => (
        <EnvironmentRow
          key={i}
          env={env}
          index={i}
          repoOptions={repoOptions}
          jobOptions={jobOptions}
          onChange={(next) => save(list.map((e, j) => (j === i ? next : e)))}
          onRemove={() => save(list.filter((_, j) => j !== i))}
        />
      ))}
      {list.length < MAX_ENVIRONMENTS ? (
        <Button
          type="button"
          variant="soft"
          size="sm"
          className="self-start bg-card"
          onClick={() => save([...list, { provider: list.at(-1)?.provider || "github" }])}
        >
          Add environment
        </Button>
      ) : null}
    </div>
  );
}
