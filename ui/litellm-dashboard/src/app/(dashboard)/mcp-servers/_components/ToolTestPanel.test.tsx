import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ToolTestPanel } from "./ToolTestPanel";
import { InputSchema, MCPTool } from "@/components/mcp_tools/types";

vi.mock("@/components/molecules/notifications_manager", () => ({
  default: {
    success: vi.fn(),
    fromBackend: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
  },
}));

const buildTool = (schema: InputSchema | string): MCPTool => ({
  name: "demo-tool",
  description: "demo",
  inputSchema: schema,
  mcp_info: { server_name: "demo-server" },
});

const renderPanel = (schema: InputSchema | string) =>
  render(
    <ToolTestPanel
      tool={buildTool(schema)}
      onSubmit={vi.fn()}
      isLoading={false}
      result={null}
      error={null}
      onClose={vi.fn()}
    />,
  );

describe("ToolTestPanel defaults", () => {
  it("pre-populates primitive, array, and nested object inputs from schema", () => {
    const schema: InputSchema = {
      type: "object",
      properties: {
        message: { type: "string", description: "Prompt text" },
        attempts: { type: "integer" },
        ratio: { type: "number", default: 0.4 },
        active: { type: "boolean", default: true },
        keywords: {
          type: "array",
          items: { type: "string" },
          description: "keywords array",
        },
        payload: {
          type: "object",
          properties: {
            user: {
              type: "object",
              properties: {
                id: { type: "string", description: "user id" },
                tags: {
                  type: "array",
                  items: { type: "string" },
                  default: [],
                  description: "optional tags",
                },
              },
              required: ["id"],
            },
            context: {
              type: "object",
              properties: {
                topic: { type: "string" },
                extra: {
                  type: "object",
                  properties: {
                    note: { type: "string" },
                    score: { type: "number" },
                  },
                },
              },
              required: ["topic"],
            },
          },
          required: ["user", "context"],
        },
      },
    };

    renderPanel(schema);

    expect(screen.getByLabelText("message")).toHaveValue("");
    expect(screen.getByLabelText("attempts")).toHaveValue(0);
    expect(screen.getByLabelText("ratio")).toHaveValue(0.4);
    expect(screen.getByTitle("True")).toBeInTheDocument();

    const keywordsTextarea = screen.getByTestId("textarea-keywords");
    expect(JSON.parse(keywordsTextarea.value)).toEqual([""]);

    const payloadTextarea = screen.getByTestId("textarea-payload");
    expect(JSON.parse(payloadTextarea.value)).toEqual({
      user: {
        id: "",
        tags: [""],
      },
      context: {
        topic: "",
        extra: {
          note: "",
          score: 0,
        },
      },
    });
  });

  it("uses nested params schema when present", () => {
    const schema: InputSchema = {
      type: "object",
      properties: {
        params: {
          type: "object",
          properties: {
            query: { type: "string" },
            filters: {
              type: "object",
              properties: {
                tag: { type: "string" },
                metadata: {
                  type: "object",
                  properties: {
                    source: { type: "string" },
                  },
                },
              },
            },
          },
        },
      },
    };

    renderPanel(schema);

    expect(screen.getByLabelText("query")).toBeInTheDocument();
    const filtersTextarea = screen.getByTestId("textarea-filters");
    expect(JSON.parse(filtersTextarea.value)).toEqual({
      tag: "",
      metadata: { source: "" },
    });
  });

  it("falls back to a plain input when schema is missing", () => {
    renderPanel("tool_input_schema");

    expect(screen.getByPlaceholderText("Enter input for this tool")).toBeInTheDocument();
    expect(screen.queryByText("No parameters required")).not.toBeInTheDocument();
  });

  it("renders the call button as type=button so a click never also triggers native form submission", () => {
    const schema: InputSchema = {
      type: "object",
      properties: {
        message: { type: "string", description: "Prompt text" },
      },
    };

    renderPanel(schema);

    const callButton = screen.getByRole("button", { name: "Call Tool" });
    expect(callButton.closest("form")).not.toBeNull();
    expect(callButton).toHaveAttribute("type", "button");
  });

  it("renders inputs for nullable (type-array) schema properties instead of leaving them blank", () => {
    // JSON Schema represents an optional/nullable field as an array type, e.g. ["string", "null"] -
    // the shape Pydantic's model_json_schema() emits for Optional[str]. A real Azure DevOps MCP tool
    // schema (testplan_test_suite_write) declares its optional fields exactly this way.
    const schema: InputSchema = {
      type: "object",
      properties: {
        name: { type: ["string", "null"], description: "Optional name" },
        parentSuiteId: { type: ["integer", "null"], description: "Optional parent suite id" },
        active: { type: ["boolean", "null"], description: "Optional flag" },
      },
    };

    renderPanel(schema);

    expect(screen.getByLabelText("name")).toHaveValue("");
    expect(screen.getByLabelText("parentSuiteId")).toHaveValue(0);
    expect(screen.getByLabelText("active")).toBeInTheDocument();
  });

  it("coerces a nullable integer field to a number on submit, not a string", async () => {
    const schema: InputSchema = {
      type: "object",
      properties: {
        parentSuiteId: { type: ["integer", "null"], description: "Optional parent suite id" },
      },
    };
    const onSubmit = vi.fn();

    render(
      <ToolTestPanel
        tool={buildTool(schema)}
        onSubmit={onSubmit}
        isLoading={false}
        result={null}
        error={null}
        onClose={vi.fn()}
      />,
    );

    const input = screen.getByLabelText("parentSuiteId");
    await userEvent.clear(input);
    await userEvent.type(input, "42");
    await userEvent.click(screen.getByRole("button", { name: "Call Tool" }));

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ parentSuiteId: 42 }));
  });
});
