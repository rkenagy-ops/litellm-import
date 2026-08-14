import React, { forwardRef, useImperativeHandle, useMemo } from "react";
import { Form, Input, InputNumber, Select, Tooltip } from "antd";
import { InfoCircleOutlined } from "@ant-design/icons";
import { MCPTool, InputSchema, InputSchemaProperty } from "./types";

const isPlainObject = (value: unknown): value is Record<string, any> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// JSON Schema allows "type" to be an array (e.g. ["string", "null"]) for a nullable field, the
// shape Pydantic's model_json_schema() emits for Optional[str] / str | None. Every branch below
// that decides a widget or a value conversion from a property's type needs the single effective
// (non-null) type, not the raw field verbatim.
function resolveSchemaType(type: InputSchemaProperty["type"] | undefined): string | undefined {
  if (Array.isArray(type)) {
    return type.find((t) => t !== "null") ?? type[0];
  }
  return type;
}

function buildArrayItems(items?: InputSchemaProperty | InputSchemaProperty[]): any[] {
  if (!items) return [];
  if (Array.isArray(items)) {
    return items.map((item) => buildDefaultValue(item)).filter((value) => value !== undefined);
  }
  const itemDefault = buildDefaultValue(items);
  return itemDefault !== undefined ? [itemDefault] : [];
}

function buildDefaultValue(prop?: InputSchemaProperty, overrideDefault?: any): any {
  if (!prop) return undefined;
  const effectiveDefault = overrideDefault !== undefined ? overrideDefault : prop.default;
  const effectiveType = resolveSchemaType(prop.type);

  if (effectiveType === "object") {
    const base = isPlainObject(effectiveDefault) ? { ...effectiveDefault } : {};
    if (prop.properties) {
      Object.entries(prop.properties).forEach(([childKey, childProp]) => {
        base[childKey] = buildDefaultValue(childProp, base[childKey]);
      });
    }
    return base;
  }

  if (effectiveType === "array") {
    if (Array.isArray(effectiveDefault)) {
      const itemSchema = prop.items;
      if (!itemSchema) return effectiveDefault;
      if (effectiveDefault.length === 0) {
        const sample = buildArrayItems(itemSchema);
        return sample.length ? sample : effectiveDefault;
      }
      if (Array.isArray(itemSchema)) {
        return effectiveDefault.map((value, index) => {
          const schema = itemSchema[index] ?? itemSchema[itemSchema.length - 1];
          return buildDefaultValue(schema, value);
        });
      }
      return effectiveDefault.map((value) => buildDefaultValue(itemSchema, value));
    }
    if (effectiveDefault !== undefined) return effectiveDefault;
    return buildArrayItems(prop.items);
  }

  if (effectiveDefault !== undefined) return effectiveDefault;
  switch (effectiveType) {
    case "integer":
    case "number":
      return 0;
    case "boolean":
      return false;
    case "string":
    default:
      return "";
  }
}

const getInitialValueForField = (prop: InputSchemaProperty): any => {
  const defaultValue = buildDefaultValue(prop);
  const effectiveType = resolveSchemaType(prop.type);
  if (effectiveType === "object" || effectiveType === "array") {
    const fallback = effectiveType === "array" ? [] : {};
    return JSON.stringify(defaultValue ?? fallback, null, 2);
  }
  return defaultValue;
};

function convertFormValues(
  values: Record<string, any>,
  actualSchema: InputSchema,
  schema: InputSchema,
): Record<string, any> {
  const convertedValues: Record<string, any> = {};
  const schemaToUse = actualSchema;

  Object.entries(values).forEach(([key, value]) => {
    const prop = schemaToUse.properties?.[key];
    if (prop && value !== null && value !== undefined && value !== "") {
      const effectiveType = resolveSchemaType(prop.type);
      switch (effectiveType) {
        case "boolean":
          convertedValues[key] = value === "true" || value === true;
          break;
        case "number":
        case "integer": {
          const numericValue = Number(value);
          convertedValues[key] = Number.isNaN(numericValue)
            ? value
            : effectiveType === "integer"
              ? Math.trunc(numericValue)
              : numericValue;
          break;
        }
        case "object":
        case "array": {
          try {
            const parsed = typeof value === "string" ? JSON.parse(value) : value;
            const isValidObject =
              effectiveType === "object" && parsed !== null && typeof parsed === "object" && !Array.isArray(parsed);
            const isValidArray = effectiveType === "array" && Array.isArray(parsed);
            if ((effectiveType === "object" && isValidObject) || (effectiveType === "array" && isValidArray)) {
              convertedValues[key] = parsed;
            } else {
              convertedValues[key] = value;
            }
          } catch {
            convertedValues[key] = value;
          }
          break;
        }
        case "string":
          convertedValues[key] = String(value);
          break;
        default:
          convertedValues[key] = value;
      }
    } else if (value !== null && value !== undefined && value !== "") {
      convertedValues[key] = value;
    }
  });

  const isNestedParams =
    resolveSchemaType(schema.properties?.params?.type) === "object" && schema.properties?.params?.properties;

  return isNestedParams ? { params: convertedValues } : convertedValues;
}

export interface MCPToolArgumentsFormRef {
  getSubmitValues: () => Promise<Record<string, any>>;
}

interface MCPToolArgumentsFormProps {
  tool: MCPTool;
  className?: string;
}

const MCPToolArgumentsForm = forwardRef<MCPToolArgumentsFormRef, MCPToolArgumentsFormProps>(
  ({ tool, className }, ref) => {
    const [form] = Form.useForm();

    const schema: InputSchema = useMemo(() => {
      if (typeof tool.inputSchema === "string") {
        return {
          type: "object",
          properties: {
            input: {
              type: "string",
              description: "Input for this tool",
            },
          },
          required: ["input"],
        };
      }
      return tool.inputSchema as InputSchema;
    }, [tool.inputSchema]);

    const actualSchema: InputSchema = useMemo(() => {
      if (resolveSchemaType(schema.properties?.params?.type) === "object" && schema.properties?.params?.properties) {
        return {
          type: "object",
          properties: schema.properties.params.properties,
          required: schema.properties.params.required || [],
        };
      }
      return schema;
    }, [schema]);

    useImperativeHandle(ref, () => ({
      getSubmitValues: async () => {
        const values = await form.validateFields();
        return convertFormValues(values, actualSchema, schema);
      },
    }));

    React.useEffect(() => {
      form.resetFields();
      if (!actualSchema.properties) return;

      const initialValues: Record<string, any> = {};
      Object.entries(actualSchema.properties).forEach(([key, prop]) => {
        initialValues[key] = getInitialValueForField(prop);
      });
      form.setFieldsValue(initialValues);
    }, [form, actualSchema, tool]);

    if (typeof tool.inputSchema === "string") {
      return (
        <Form form={form} layout="vertical" className={className}>
          <Form.Item
            label={
              <span className="text-sm font-medium text-gray-700">
                Input <span className="text-red-500">*</span>
              </span>
            }
            name="input"
            rules={[{ required: true, message: "Please enter input for this tool" }]}
          >
            <Input placeholder="Enter input for this tool" />
          </Form.Item>
        </Form>
      );
    }

    if (!actualSchema.properties) {
      return (
        <Form form={form} layout="vertical" className={className}>
          <div className="py-4 text-center text-sm text-gray-500">No parameters required for this tool.</div>
        </Form>
      );
    }

    return (
      <Form form={form} layout="vertical" className={className}>
        {Object.entries(actualSchema.properties).map(([key, prop]) => {
          const initialValue = getInitialValueForField(prop);
          const fieldKey = `${tool.name}-${key}`;
          const effectiveType = resolveSchemaType(prop.type);
          return (
            <Form.Item
              key={fieldKey}
              label={
                <span className="text-sm font-medium text-gray-700 flex items-center">
                  {key} {actualSchema.required?.includes(key) && <span className="text-red-500">*</span>}
                  {prop.description && (
                    <Tooltip title={prop.description}>
                      <InfoCircleOutlined className="ml-2 text-gray-400 hover:text-gray-600" />
                    </Tooltip>
                  )}
                </span>
              }
              name={key}
              initialValue={initialValue}
              rules={[
                {
                  required: actualSchema.required?.includes(key),
                  message: `Please enter ${key}`,
                },
                ...(effectiveType === "object" || effectiveType === "array"
                  ? [
                      {
                        validator: (_rule: any, value: any) => {
                          if (
                            (value === undefined || value === null || value === "") &&
                            !actualSchema.required?.includes(key)
                          ) {
                            return Promise.resolve();
                          }
                          try {
                            const parsed = typeof value === "string" ? JSON.parse(value) : value;
                            const isValidObject =
                              effectiveType === "object" &&
                              parsed !== null &&
                              typeof parsed === "object" &&
                              !Array.isArray(parsed);
                            const isValidArray = effectiveType === "array" && Array.isArray(parsed);
                            if (
                              (effectiveType === "object" && isValidObject) ||
                              (effectiveType === "array" && isValidArray)
                            ) {
                              return Promise.resolve();
                            }
                            return Promise.reject(
                              new Error(
                                effectiveType === "object" ? "Please enter a JSON object" : "Please enter a JSON array",
                              ),
                            );
                          } catch {
                            return Promise.reject(new Error("Invalid JSON"));
                          }
                        },
                      },
                    ]
                  : []),
              ]}
            >
              {effectiveType === "string" && prop.enum ? (
                <Select
                  placeholder={`Select ${key}`}
                  allowClear={!actualSchema.required?.includes(key)}
                  options={prop.enum.map((v) => ({ value: v, label: v }))}
                />
              ) : effectiveType === "string" && !prop.enum ? (
                <Input placeholder={prop.description || `Enter ${key}`} allowClear />
              ) : effectiveType === "number" || effectiveType === "integer" ? (
                <InputNumber
                  step={effectiveType === "integer" ? 1 : undefined}
                  placeholder={prop.description || `Enter ${key}`}
                  className="w-full"
                  style={{ width: "100%" }}
                />
              ) : effectiveType === "boolean" ? (
                <Select
                  placeholder={`Select ${key}`}
                  allowClear={!actualSchema.required?.includes(key)}
                  options={[
                    { value: true, label: "True" },
                    { value: false, label: "False" },
                  ]}
                />
              ) : effectiveType === "object" || effectiveType === "array" ? (
                <Input.TextArea
                  rows={effectiveType === "object" ? 4 : 3}
                  placeholder={
                    prop.description ||
                    (effectiveType === "object" ? `Enter JSON object for ${key}` : `Enter JSON array for ${key}`)
                  }
                  spellCheck={false}
                  className="font-mono"
                />
              ) : (
                <Input placeholder={prop.description || `Enter ${key}`} allowClear />
              )}
            </Form.Item>
          );
        })}
      </Form>
    );
  },
);

MCPToolArgumentsForm.displayName = "MCPToolArgumentsForm";

export default MCPToolArgumentsForm;
