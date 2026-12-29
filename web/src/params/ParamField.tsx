import { Checkbox, Input, NativeSelect } from "@jsudc/react/ui";
import { useId } from "react";
import { useText } from "../text/index.ts";
import { applies, isNumeric, type Param, problemOf, type Schema, type Values } from "./schema.ts";

interface Props {
  param: Param;
  schema: Schema;
  values: Values;
  onChange: (value: unknown) => void;
}

/** Jedan parametar: kontrolu bira tip iz šeme, ne ime parametra. */
export function ParamField({ param, schema, values, onChange }: Props) {
  const { t, number } = useText();
  const id = useId();
  const value = values[param.name];
  const problem = problemOf(param, value);
  const active = applies(param, values);
  // Šema modele opisuje posebno; vezani su za parametar „model".
  const model =
    param.name === "model" ? schema.models.find((known) => known.id === value) : undefined;

  const describedBy = `${id}-about`;
  const common = { id, "aria-describedby": describedBy, "aria-invalid": problem !== null };
  return (
    <div className="param" data-param={param.name} data-active={active}>
      <div className="param-head">
        <label htmlFor={id}>{param.title}</label>
        {isNumeric(param) ? (
          <Input
            {...common}
            type="number"
            className="param-number"
            min={param.minimum}
            max={param.maximum}
            step={param.step}
            value={typeof value === "number" ? value : ""}
            onChange={(event) =>
              onChange(event.target.value === "" ? null : event.target.valueAsNumber)
            }
          />
        ) : param.type === "boolean" ? (
          <Checkbox
            id={id}
            checked={value === true}
            onCheckedChange={(checked) => onChange(checked === true)}
          />
        ) : null}
      </div>

      {isNumeric(param) && param.minimum !== undefined && param.maximum !== undefined ? (
        <input
          type="range"
          aria-label={param.title}
          min={param.minimum}
          max={param.maximum}
          step={param.step}
          value={typeof value === "number" ? value : param.minimum}
          onChange={(event) => onChange(event.target.valueAsNumber)}
        />
      ) : null}
      {param.options ? (
        <NativeSelect
          {...common}
          value={String(value)}
          onChange={(event) => onChange(event.target.value)}
        >
          {param.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.title}
            </option>
          ))}
        </NativeSelect>
      ) : !isNumeric(param) && param.type !== "boolean" ? (
        <Input
          {...common}
          value={String(value ?? "")}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : null}

      <div id={describedBy} className="hint">
        {problem ? (
          <p className="problem" role="alert">
            {t(
              problem.term,
              Object.fromEntries(
                Object.entries(problem.vars ?? {}).map(([name, limit]) => [name, number(limit)]),
              ),
            )}
          </p>
        ) : null}
        {active ? null : <p className="inactive">{appliesText()}</p>}
        <p>{model?.description ?? param.description}</p>
        {model && !model.installed ? <p className="problem">{t("MODEL_MISSING")}</p> : null}
      </div>
    </div>
  );

  function appliesText() {
    const { param: name = "", values: allowed = [] } = param.appliesTo ?? {};
    const other = schema.params.find((candidate) => candidate.name === name);
    const titles = allowed.map(
      (value) => other?.options?.find((option) => option.value === value)?.title ?? String(value),
    );
    return t("APPLIES_TO", { param: other?.title ?? name, values: titles.join(", ") });
  }
}
