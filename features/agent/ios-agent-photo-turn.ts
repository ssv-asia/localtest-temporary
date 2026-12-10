import type { ChatContentPart, ChatMessage } from '@/lib/gateway-client';

// The signed Gateway maps this installed-client alias to its reviewed vision
// model. Do not request the user's manually chosen Agent text model.
export const iosAgentPhotoRoute = 'openrouter/unlimited';
export function buildIosAgentPhotoTurn(parts:ChatContentPart[],prompt:string):ChatMessage[]|null {
  if(!Array.isArray(parts)||typeof prompt!=='string'||prompt.length>16000)return null;
  const images=parts.filter(part=>part?.type==='image_url');
  if(images.length!==1)return null;
  const image=images[0];
  const url=image.image_url?.url;
  if(typeof url!=='string'||url.length>560023||!/^data:image\/jpeg;base64,[a-z0-9+/]+={0,2}$/i.test(url))return null;
  return [{role:'user',content:[
    {type:'text',text:'Analyze this photo and answer the question. This is a read-only photo turn: do not call tools or claim you saved, sent, or changed anything.\n\n'+(prompt.trim()||'Describe the attached photo.')},
    {type:'image_url',image_url:{url}},
  ]}];
}
