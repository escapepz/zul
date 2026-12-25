local MODULE_NAME = "MyZULGuardrails"

local DENY_KEYS = {
    modData = true,
    inventory = true,
    knownRecipes = true,
}

local function safeContext(ctx, maxKeys)
    if type(ctx) ~= "table" then
        return ctx
    end
    maxKeys = maxKeys or 20

    local out = {}
    local count = 0
    for k, v in pairs(ctx) do
        ---@diagnostic disable-next-line: unnecessary-if
        if not DENY_KEYS[k] then
            count = count + 1
            if count > maxKeys then
                out._truncated = true
                out._keysSeenAtCut = count
                break
            end
            out[k] = v
        end
    end
    return out
end

local function applyHooks()
    local hasZUL, ZUL = pcall(require, "zul")
    if not hasZUL or type(ZUL) ~= "table" or not ZUL.serialize then
        print("[" .. MODULE_NAME .. "] ZUL not found or invalid! Hooks not applied.")
        return
    end

    if ZUL._guardrailsApplied then
        return
    end

    local originalSerialize = ZUL.serialize

    ZUL.serialize = function(val)
        if type(val) == "table" then
            val = safeContext(val)
        end
        return originalSerialize(val)
    end

    --- Helper for level-aware payload suppression
    --- Use this for heavy data that should ONLY be logged at TRACE level
    function ZUL.traceHeavy(logger, action, payload)
        if logger:isLoggingEnabled(ZUL.Level.TRACE) then
            logger:trace(action, payload)
        else
            logger:debug(action, {
                _heavy_data = "suppressed",
                _hint = "Enable TRACE to see full payload",
            })
        end
    end

    ZUL._guardrailsApplied = true
    print(
        "["
            .. MODULE_NAME
            .. "] ZUL Guardrails: Applied (ZUL.serialize hooked, safeContext and sanitize enabled)"
    )
end

---@diagnostic disable-next-line: unnecessary-if
if Events and Events.OnGameBoot then
    Events.OnGameBoot.Add(applyHooks)
else
    -- Fallback for mock environments or manual loading
    applyHooks()
end
