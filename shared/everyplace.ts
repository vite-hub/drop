export const EVERYPLACE_CONNECT_PORT = 18478

export const thisComputerConnectUrl = (dropOrigin: string) =>
  `http://127.0.0.1:${EVERYPLACE_CONNECT_PORT}/drop/connect?origin=${encodeURIComponent(dropOrigin)}`
