import type { Request, Response } from "express";
import { getAuthenticatedUser } from "../middlewares/auth.middleware";
import { createTransfers, deleteInboxTransfer, getInbox, moveToExplorer } from "../respository/transfer.repository";
const fail=(e:unknown,res:Response)=>res.status(400).json({message:e instanceof Error?e.message:"Transfer failed."});
export function send(request:Request,response:Response){try{const rawIds=Array.isArray(request.body.itemIds)?request.body.itemIds:request.body.fileIds;const ids=Array.isArray(rawIds)?rawIds.filter((id: unknown):id is string=>typeof id==="string"):[];const recipientCode=String(request.body.recipientCode??"").toUpperCase();if(!/^DVT-\d{4}$/.test(recipientCode))throw new Error("Recipient ID must use the format DVT-1234.");createTransfers(getAuthenticatedUser(request).id,recipientCode,ids);response.status(204).end();}catch(e){fail(e,response);}}
export function inbox(request:Request,response:Response){try{response.json(getInbox(getAuthenticatedUser(request).id));}catch(e){fail(e,response);}}
export function move(request:Request,response:Response){try{const item=moveToExplorer(getAuthenticatedUser(request).id,String(request.params.transferId));response.json({itemId:item.id,itemType:item.type});}catch(e){fail(e,response);}}
export function remove(request:Request,response:Response){try{deleteInboxTransfer(getAuthenticatedUser(request).id,String(request.params.transferId));response.status(204).end();}catch(e){fail(e,response);}}
