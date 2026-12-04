// Lấy getAuthenticatedUser và repository
import type { Request, Response } from "express";
import { getAuthenticatedUser } from "../middlewares/auth.middleware";
import { cancelSentTransfer, createTransfers, deleteInboxTransfer, getInbox, getSentTransfers, moveToExplorer } from "../respository/transfer.repository";
// fail: mọi lỗi → 400 kèm message
const fail=(e:unknown,res:Response)=>res.status(400).json({message:e instanceof Error?e.message:"Transfer failed."});
// send: itemIds (hoặc fileIds cũ), chỉ giữ chuỗi
// Mã người nhận viết hoa, phải đúng DVT-1234
// createTransfers với người đăng nhập, trả 204
export async function send(request:Request,response:Response){try{const rawIds=Array.isArray(request.body.itemIds)?request.body.itemIds:request.body.fileIds;const ids=Array.isArray(rawIds)?rawIds.filter((id: unknown):id is string=>typeof id==="string"):[];const recipientCode=String(request.body.recipientCode??"").toUpperCase();if(!/^DVT-\d{4}$/.test(recipientCode))throw new Error("Recipient ID must use the format DVT-1234.");await createTransfers(getAuthenticatedUser(request).id,recipientCode,ids);response.status(204).end();}catch(e){fail(e,response);}}
// inbox: getInbox của người đăng nhập
export async function inbox(request:Request,response:Response){try{response.json(await getInbox(getAuthenticatedUser(request).id));}catch(e){fail(e,response);}}
// move: moveToExplorer, trả { itemId, itemType }
export async function move(request:Request,response:Response){try{const item=await moveToExplorer(getAuthenticatedUser(request).id,String(request.params.transferId));response.json({itemId:item.id,itemType:item.type});}catch(e){fail(e,response);}}
// remove: từ chối, trả 204
export async function remove(request:Request,response:Response){try{await deleteInboxTransfer(getAuthenticatedUser(request).id,String(request.params.transferId));response.status(204).end();}catch(e){fail(e,response);}}
// sent: getSentTransfers của người đăng nhập
export async function sent(request:Request,response:Response){try{response.json(await getSentTransfers(getAuthenticatedUser(request).id));}catch(e){fail(e,response);}}
// cancelSent: thu hồi, trả 204
export async function cancelSent(request:Request,response:Response){try{await cancelSentTransfer(getAuthenticatedUser(request).id,String(request.params.transferId));response.status(204).end();}catch(e){fail(e,response);}}
