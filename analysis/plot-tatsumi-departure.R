# Pipe the CSV from tatsumi-departure.js --csv to stdin.
d <- read.csv(file("stdin"))
png("docs/trainer-departure.png",width=1540,height=1390,res=164,bg="#fbfcfc")
navy <- "#142f47"
ink <- "#496073"
green <- "#008269"
grey <- "#8798aa"
orange <- "#bb5627"
par(mfrow=c(3,1),mar=c(2.8,4.2,2.4,1.3),oma=c(.5,.4,4,.5),las=1,
    mgp=c(1.7,.45,0),cex.axis=.87,col.axis=ink,fg=navy,
    family=if(Sys.info()[["sysname"]]=="Darwin") "Hiragino Sans" else "sans")
panel <- function(key,label,x,y) {
  plot(0,0,type="n",xlim=c(0,max(x)),ylim=range(y),xaxs="i",yaxs="i",
       axes=FALSE,xlab="離台からの時間（秒）",ylab="")
  abline(h=y,v=x,col="#dce5ea")
  axis(1,x,tick=FALSE)
  axis(2,y,tick=FALSE)
  title(main=label,adj=0,cex.main=1.09,line=.8)
  line <- function(name,col,style=1) lines(d$time,d[[paste0(name,"_",key)]],col=col,lwd=2.8,lty=style)
  line("v6",grey,2)
  line("reference",green)
  if(key=="height") line("rising",orange,3)
  points(d$time,d[[paste0("log_",key)]],pch=16,col=navy,cex=.66)
}
panel("pitch","機首角（°）",seq(0,4,.5),seq(-15,3,3))
mtext("竜海の離台と引き起こし",outer=TRUE,adj=.04,line=2,cex=1.25,font=2)
legend("topleft",inset=c(0,-.26),legend=c("竜海のログ","旧計算 v6","新計算 v7","v7 に上昇風を仮定（解析のみ）"),
       pch=c(16,NA,NA,NA),col=c(navy,grey,green,orange),lty=c(NA,2,1,3),lwd=2.7,xpd=NA,horiz=TRUE,bty="n",cex=.87)
panel("speed","ピトー指示（m/s）",seq(0,4,.5),seq(7,12,1))
panel("height","高度計の読み（m）",seq(0,15,1),seq(4,12,2))
invisible(dev.off())
