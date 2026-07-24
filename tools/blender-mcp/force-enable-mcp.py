import addon_utils
import bpy

ADDON_MODULE = "addon"

addon_utils.enable(ADDON_MODULE, default_set=True, persistent=True)
bpy.ops.wm.save_userpref()

server = getattr(bpy.types, "blendermcp_server", None)
if server is None:
    raise RuntimeError("Blender MCP addon did not register its server")

server.start()
bpy.context.scene.blendermcp_server_running = server.running
print(f"Blender MCP server running: {server.running}")
print(f"Blender MCP port: {bpy.context.scene.blendermcp_port}")
