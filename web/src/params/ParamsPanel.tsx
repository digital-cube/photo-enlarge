import { useText } from "../text/index.ts";
import { ParamField } from "./ParamField.tsx";
import type { Param, Schema, Values } from "./schema.ts";

interface Props {
  schema: Schema;
  /** Vrednosti svih parametara (`complete`). */
  values: Values;
  onChange: (values: Values) => void;
}

/** Panel nastaje iz šeme procesora: novi parametar se pojavljuje bez izmene ovog koda. */
export function ParamsPanel({ schema, values, onChange }: Props) {
  const { t } = useText();
  const fields = (params: Param[]) =>
    params.map((param) => (
      <ParamField
        key={param.name}
        param={param}
        schema={schema}
        values={values}
        onChange={(value) => onChange({ ...values, [param.name]: value })}
      />
    ));
  const advanced = schema.params.filter((param) => param.advanced);
  return (
    <div className="params">
      {fields(schema.params.filter((param) => !param.advanced))}
      {advanced.length > 0 ? (
        <details className="advanced">
          <summary>{t("ADVANCED")}</summary>
          <div className="params">{fields(advanced)}</div>
        </details>
      ) : null}
    </div>
  );
}
