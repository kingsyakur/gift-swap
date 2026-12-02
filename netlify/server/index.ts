import { getWebSockets, onShutdown, upgradeWebSocket } from '@netlify/server'
import type { Config } from '@netlify/server'
import { createGame } from './game.ts'
import { flushWall, readWall, saveSwap } from './wall.ts'

const game = createGame(saveSwap)

onShutdown(async () => {
  for (const socket of getWebSockets()) socket.close(1012, 'Server restarting')
  await flushWall()
})

export default async (request: Request) => {
  const { pathname, origin } = new URL(request.url)
  if (pathname === '/api/room') {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('Connect with a WebSocket client.', { status: 426 })
    const clientOrigin = request.headers.get('origin')
    if (clientOrigin && clientOrigin !== origin) return new Response('Invalid origin.', { status: 403 })
    const { socket, response } = upgradeWebSocket(request, { idleTimeout: 30 })
    const connection = game.connect(socket)
    socket.onmessage = event => connection.receive(event.data)
    socket.onclose = connection.disconnect
    return response
  }
  if (pathname === '/api/wall' && request.method === 'GET') {
    try {
      return Response.json(await readWall(), { headers: { 'cache-control': 'no-store' } })
    } catch (error) {
      console.error('Could not read the Gift Wall', error)
      return Response.json({ error: 'The Gift Wall is taking a cocoa break. Try again shortly.' }, { status: 503 })
    }
  }
  return new Response('Not found', { status: 404 })
}

export const config: Config = { path: '/api/*' }
