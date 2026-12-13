-- @author eScape <https://github.com/escapepz/ZUL>

local ZUL = require("zul")

local function initializeZUL(force)
    local sandbox = ZUL.sandboxOptions
    local wasLoaded = sandbox.loaded

    ZUL.loadSandboxOptions(force)

    local isLoaded = sandbox.loaded
    local logger = ZUL.new("ZUL")
    logger:setLevel("TRACE")

    ---@diagnostic disable-next-line: unnecessary-if
    if not wasLoaded and isLoaded then
        ZUL._initLogged = true
        logger:info("ZUL Framework initialized with sandbox settings")
        logger:debug("Global Level: " .. (sandbox.globalLogLevel or "INFO"))

        local includeCount = 0
        for _ in pairs(sandbox.includeMods) do
            includeCount = includeCount + 1
        end
        if includeCount > 0 then
            logger:debug("Filtering enabled for " .. includeCount .. " mods")
        end
    elseif wasLoaded and isLoaded and force then
        logger:trace("ZUL sandbox settings refreshed (Server Sync)")

        ---@diagnostic disable-next-line: unnecessary-if
    elseif not isLoaded then
        logger:trace("ZUL searching for SandboxVars...")
    end
end

Events.OnGameBoot.Add(function()
    -- A dedicated server and an MP client have the sandbox of the session before this event.
    -- Single-player gets it only after OnInitWorld, so there the first read is later.
    if isServer() or isClient() then
        initializeZUL()
    end
end)
Events.OnInitGlobalModData.Add(function()
    initializeZUL(true)
end)
-- Final entry check for Client and Server environments.
-- On the Server, OnGameStart will never fire (silent).
Events.OnGameStart.Add(function()
    initializeZUL(true)
end)
-- On the Client, OnServerStarted will never fire (silent).
Events.OnServerStarted.Add(function()
    initializeZUL(true)
end)
