import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import MCPToolArgumentsForm, { MCPToolArgumentsFormRef } from "./MCPToolArgumentsForm";
import { InputSchema, MCPTool } from "./types";

const buildTool = (schema: InputSchema): MCPTool => ({
  name: "demo-tool",
  description: "demo",
  inputSchema: schema,
  mcp_info: { server_name: "demo-server" },
});

describe("MCPToolArgumentsForm nullable schema types", () => {
  it("renders inputs for nullable (type-array) schema properties instead of a plain text fallback", () => {
    // JSON Schema represents an optional/nullable field as an array type, e.g. ["integer", "null"] -
    // the shape Pydantic's model_json_schema() emits for Optional[int]. Unlike ToolTestPanel, this
    // component has a final "else" branch that falls back to a plain text Input, so the bug here
    // is a wrong widget (text instead of number), not a missing one.
    const schema: InputSchema = {
      type: "object",
      properties: {
        parentSuiteId: { type: ["integer", "null"], description: "Optional parent suite id" },
      },
    };

    render(<MCPToolArgumentsForm tool={buildTool(schema)} />);

    const input = screen.getByLabelText("parentSuiteId");
    expect(input).toHaveValue("0");
  });

  it("coerces a nullable integer field to a number in getSubmitValues, not a string", async () => {
    const schema: InputSchema = {
      type: "object",
      properties: {
        parentSuiteId: { type: ["integer", "null"], description: "Optional parent suite id" },
      },
    };

    const ref = React.createRef<MCPToolArgumentsFormRef>();
    render(<MCPToolArgumentsForm ref={ref} tool={buildTool(schema)} />);

    const input = screen.getByLabelText("parentSuiteId");
    await userEvent.clear(input);
    await userEvent.type(input, "42");

    const values = await ref.current!.getSubmitValues();
    expect(values).toEqual(expect.objectContaining({ parentSuiteId: 42 }));
  });
});
