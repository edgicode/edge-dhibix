import { ModulePage } from "../../../../components/module-page";
export default async function Page({params}:{params:Promise<{serverId:string}>}){const {serverId}=await params;return <ModulePage serverId={serverId} title="networking"/>}
