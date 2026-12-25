d <- read.csv(file("stdin"))
g <- subset(d, !is.na(gps))
d <- subset(d, !is.na(main))
png("docs/trainer-wind.png",width=1500,height=1100,res=160,bg="#fbfcfc")
ink <- "#122f49"
blue <- "#377cbd"
green <- "#008269"
orange <- "#bd5326"
par(mfrow=c(2,1),mar=c(2.7,4.2,3.4,1.3),las=1,mgp=c(1.7,.45,0),
    cex.axis=.86,col.axis=ink,fg=ink,
    family=if(Sys.info()[["sysname"]]=="Darwin") "Hiragino Sans" else "sans")
panel <- function(label,yticks,ref,rise,keys) {
  plot(0,0,type="n",xlim=c(2.75,15),ylim=range(yticks),xaxs="i",yaxs="i",axes=FALSE,
       xlab="離台からの時間（秒）",ylab="")
  rect(4.896,min(yticks),6.896,max(yticks),col="#f6eede",border=NA)
  abline(v=3:15,h=yticks,col="#d7e3ea")
  axis(1,3:15,tick=FALSE)
  axis(2,yticks,tick=FALSE)
  title(main=label,adj=0,cex.main=1.03,line=2.03)
  legend("topleft",inset=c(0,-.14),xpd=NA,bty="n",horiz=TRUE,cex=.84,
         legend=c(keys,"基準風","上昇流を追加"),col=c(ink,blue,green,orange),
         pch=c(16,1,NA,NA),lty=c(NA,NA,1,2),lwd=c(1,1,2.5,2.5))
  lines(d$t,ref,lwd=2.6,col=green)
  lines(d$t,rise,lwd=2.6,col=orange,lty=2)
}
panel("高度の変化（m）　離台 3.90 秒後を基準",seq(-1.5,3,.5),d$ref,d$rise,c("GPS","気圧計"))
points(g$t,g$gps,col=ink,pch=16)
points(d$t,d$baro,col=blue,pch=1,cex=.78)
panel("機体の法線方向の比力（m/s²）",seq(8,12,.5),d$baseForce,d$riseForce,c("主 IMU","空力計側 IMU"))
points(d$t,d$main,col=ink,pch=16,cex=.77)
points(d$t,d$air,col=blue,pch=1,cex=.82)
invisible(dev.off())
